import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  hasBearerToken,
  isAllowedLocalhostHost,
  isAllowedLocalhostOrigin,
  writeOwnerTokenFile,
} from './httpSecurity.js';
import { McpLogger, type McpAuditLogEntry } from './logger.js';

export interface PanelMetadata {
  readonly port: number;
  readonly pid: number;
  readonly tokenPath: string;
}

export interface SharedPanelHandle {
  readonly isLeader: boolean;
  readonly baseUrl: string;
  readonly bearerToken: string;
  recordLog(entry: Omit<McpAuditLogEntry, 'timestamp'>): Promise<void>;
  listState(): Promise<{ readonly logs: readonly McpAuditLogEntry[] }>;
  close(): Promise<void>;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.length;
    if (total > 256 * 1024) {
      throw new Error('Request body too large');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(html);
}

function renderDashboardHtml(token: string): string {
  const safeToken = JSON.stringify(token);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>BrudOS MCP Activity Feed</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; background: #0f172a; color: #e2e8f0; }
    h1 { font-size: 1.25rem; margin: 0 0 12px; }
    .meta { color: #94a3b8; font-size: 0.875rem; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; background: #1e293b; border-radius: 8px; overflow: hidden; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #334155; font-size: 0.875rem; vertical-align: top; }
    th { background: #0b1220; color: #94a3b8; font-weight: 600; }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border-radius: 999px; font-size: 0.75rem; font-weight: 600; }
    .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
    .green { background: rgba(34, 197, 94, 0.15); color: #4ade80; }
    .green .dot { background: #22c55e; }
    .yellow { background: rgba(234, 179, 8, 0.15); color: #facc15; }
    .yellow .dot { background: #eab308; }
    .red { background: rgba(239, 68, 68, 0.15); color: #f87171; }
    .red .dot { background: #ef4444; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.8rem; color: #cbd5e1; }
  </style>
</head>
<body>
  <h1>BrudOS MCP Live Activity Feed</h1>
  <div class="meta">Localhost-only audit stream (<code>127.0.0.1</code>) · Secret-redacted</div>
  <table>
    <thead>
      <tr><th>Time</th><th>Client</th><th>Tool</th><th>Decision</th><th>Args / Detail</th></tr>
    </thead>
    <tbody id="feed"></tbody>
  </table>
  <script>
    const token = ${safeToken};
    function tone(d) {
      if (d === 'allow' || d === 'allowed' || d === 'approved') return 'green';
      if (d === 'ask' || d === 'pending_confirmation') return 'yellow';
      return 'red';
    }
    function esc(s) {
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    }
    async function refresh() {
      try {
        const res = await fetch('/api/state', { headers: { authorization: 'Bearer ' + token } });
        if (!res.ok) return;
        const data = await res.json();
        const rows = (data.logs || []).slice().reverse().map((e) => {
          const info = [e.detail, e.args ? JSON.stringify(e.args) : ''].filter(Boolean).join(' · ');
          return '<tr>'
            + '<td><code>' + esc(e.timestamp) + '</code></td>'
            + '<td>' + esc(e.client) + '</td>'
            + '<td><code>' + esc(e.tool) + '</code></td>'
            + '<td><span class="badge ' + tone(e.decision) + '"><span class="dot"></span>' + esc(e.decision) + '</span></td>'
            + '<td><code>' + esc(info || '-') + '</code></td>'
            + '</tr>';
        });
        document.getElementById('feed').innerHTML = rows.join('');
      } catch {}
    }
    refresh();
    setInterval(refresh, 2000);
  </script>
</body>
</html>`;
}

/**
 * Starts (or joins) the shared `127.0.0.1` read-only activity log panel using
 * atomic exclusive lock creation (`mcp-panel.lock`) and stale PID detection.
 */
export async function acquireSharedPanel(options: {
  readonly home: string;
  readonly logger: McpLogger;
}): Promise<SharedPanelHandle> {
  mkdirSync(options.home, { recursive: true, mode: 0o700 });
  const lockPath = join(options.home, 'mcp-panel.lock');
  const metaPath = join(options.home, 'mcp-panel.json');
  const tokenPath = join(options.home, 'mcp-panel.token');

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(lockPath, 'wx', 0o600);
      writeFileSync(fd, JSON.stringify({ pid: process.pid }), 'utf8');
      closeSync(fd);
      return await startLeaderPanel({ home: options.home, lockPath, metaPath, tokenPath, logger: options.logger });
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }

      let existingPid = 0;
      try {
        const rawLock = JSON.parse(readFileSync(lockPath, 'utf8')) as { pid?: number };
        existingPid = typeof rawLock.pid === 'number' ? rawLock.pid : 0;
      } catch {
        existingPid = 0;
      }

      if (!isPidAlive(existingPid)) {
        try { unlinkSync(lockPath); } catch { /* ignore */ }
        try { unlinkSync(metaPath); } catch { /* ignore */ }
        continue;
      }

      try {
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as PanelMetadata;
        const bearerToken = readFileSync(meta.tokenPath, 'utf8').trim();
        return createFollowerProxy({
          baseUrl: `http://127.0.0.1:${meta.port}`,
          bearerToken,
          logger: options.logger,
        });
      } catch {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }

  throw new Error('Failed to acquire or join shared MCP control panel');
}

async function startLeaderPanel(ctx: {
  readonly home: string;
  readonly lockPath: string;
  readonly metaPath: string;
  readonly tokenPath: string;
  readonly logger: McpLogger;
}): Promise<SharedPanelHandle> {
  const bearerToken = writeOwnerTokenFile(ctx.tokenPath);
  let boundPort = 0;

  const server: Server = createServer(async (req, res) => {
    if (!isAllowedLocalhostHost(req.headers.host, boundPort)) {
      sendJson(res, 403, { error: 'Forbidden host header' });
      return;
    }
    if (!isAllowedLocalhostOrigin(req.headers.origin, boundPort)) {
      sendJson(res, 403, { error: 'Forbidden origin header' });
      return;
    }

    const url = new URL(req.url ?? '/', `http://127.0.0.1:${boundPort}`);
    const method = req.method ?? 'GET';
    const queryToken = url.searchParams.get('token');
    const authorized = hasBearerToken(req.headers.authorization, bearerToken)
      || (url.pathname === '/' && queryToken === bearerToken);

    if (!authorized) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    if (url.pathname === '/' && method === 'GET') {
      sendHtml(res, 200, renderDashboardHtml(bearerToken));
      return;
    }

    if (url.pathname === '/api/state' && method === 'GET') {
      sendJson(res, 200, { logs: ctx.logger.list() });
      return;
    }

    if (url.pathname === '/api/logs' && method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const rawArgs = (typeof body.args === 'object' && body.args !== null && !Array.isArray(body.args))
          ? (body.args as Readonly<Record<string, unknown>>)
          : undefined;
        ctx.logger.record({
          client: String(body.client ?? 'unknown'),
          tool: String(body.tool ?? 'unknown'),
          decision: (body.decision as McpAuditLogEntry['decision']) ?? 'allow',
          ...(typeof body.detail === 'string' ? { detail: body.detail } : {}),
          ...(rawArgs ? { args: rawArgs } : {}),
        });
        sendJson(res, 200, { ok: true });
      } catch (error: unknown) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : 'Bad request' });
      }
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        boundPort = addr.port;
      }
      resolveListen();
    });
  });

  const metadata: PanelMetadata = {
    port: boundPort,
    pid: process.pid,
    tokenPath: ctx.tokenPath,
  };
  writeFileSync(ctx.metaPath, JSON.stringify(metadata), { encoding: 'utf8', mode: 0o600 });

  let closed = false;
  return {
    isLeader: true,
    baseUrl: `http://127.0.0.1:${boundPort}`,
    bearerToken,
    async recordLog(entry) {
      ctx.logger.record(entry);
    },
    async listState() {
      return { logs: ctx.logger.list() };
    },
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      try { unlinkSync(ctx.metaPath); } catch { /* ignore */ }
      try { unlinkSync(ctx.lockPath); } catch { /* ignore */ }
    },
  };
}

function createFollowerProxy(ctx: {
  readonly baseUrl: string;
  readonly bearerToken: string;
  readonly logger: McpLogger;
}): SharedPanelHandle {
  const headers = {
    authorization: `Bearer ${ctx.bearerToken}`,
    'content-type': 'application/json',
  };

  return {
    isLeader: false,
    baseUrl: ctx.baseUrl,
    bearerToken: ctx.bearerToken,
    async recordLog(entry) {
      try {
        await fetch(`${ctx.baseUrl}/api/logs`, {
          method: 'POST',
          headers,
          body: JSON.stringify(entry),
        });
      } catch {
        ctx.logger.record(entry);
      }
    },
    async listState() {
      const res = await fetch(`${ctx.baseUrl}/api/state`, { headers });
      if (!res.ok) {
        return { logs: [] };
      }
      return await res.json() as { logs: readonly McpAuditLogEntry[] };
    },
    async close() {
      // Followers do not own the leader lock or HTTP server.
    },
  };
}
