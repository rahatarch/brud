import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { ApprovalQueue, type ApprovalStatus, type PendingApproval } from './approvals.js';
import {
  constantTimeEquals,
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
  createApproval(input: {
    readonly client: string;
    readonly tool: string;
    readonly kind: string;
    readonly operation: string;
    readonly args: Record<string, unknown>;
    readonly timeoutMs: number;
  }): Promise<{ readonly approvalId: string; readonly approvalUrl: string; readonly expiresAtMs: number }>;
  getApprovalStatus(approvalId: string): Promise<ApprovalStatus>;
  waitForApproval(approvalId: string): Promise<ApprovalStatus>;
  decideApproval(approvalId: string, decision: 'approved' | 'denied', reason?: string): Promise<PendingApproval | null>;
  resolveRetryApproval(input: {
    readonly tool: string;
    readonly args: Record<string, unknown>;
  }): Promise<{ readonly status: 'approved' | 'denied' | 'pending'; readonly approvalId: string; readonly approvalUrl?: string } | null>;
  consumeOneTimeToken(approvalId: string, token: string): PendingApproval | null;
  recordLog(entry: Omit<McpAuditLogEntry, 'timestamp'>): Promise<void>;
  listState(): Promise<{ readonly approvals: readonly PendingApproval[]; readonly logs: readonly McpAuditLogEntry[] }>;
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

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) {
    return out;
  }
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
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

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders?: Record<string, string>): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...(extraHeaders ?? {}),
  });
  res.end(JSON.stringify(body));
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderApprovalHtml(approval: PendingApproval): string {
  const argsJson = escapeHtml(JSON.stringify(approval.argsPreview, null, 2));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>BrudOS MCP Approval</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 560px; margin: 48px auto; padding: 0 16px; color: #111; }
    .card { border: 1px solid #ddd; border-radius: 10px; padding: 20px; }
    pre { background: #f6f6f6; padding: 12px; border-radius: 6px; overflow-x: auto; }
    .actions { display: flex; gap: 12px; margin-top: 16px; }
    button { padding: 10px 18px; border: 0; border-radius: 6px; cursor: pointer; font-weight: 600; }
    .approve { background: #157f3d; color: #fff; }
    .deny { background: #c62828; color: #fff; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Approve AI Action?</h2>
    <p><strong>Client:</strong> ${escapeHtml(approval.client)}</p>
    <p><strong>Tool:</strong> <code>${escapeHtml(approval.tool)}</code></p>
    <p><strong>Arguments:</strong></p>
    <pre>${argsJson}</pre>
    <div class="actions">
      <button class="approve" onclick="decide('approve')">Approve</button>
      <button class="deny" onclick="decide('deny')">Deny</button>
    </div>
    <p id="status"></p>
  </div>
  <script>
    async function decide(action) {
      const res = await fetch('/api/approvals/${escapeHtml(approval.approvalId)}/' + action, { method: 'POST' });
      const data = await res.json();
      document.getElementById('status').textContent = res.ok ? ('Result: ' + data.status) : ('Error: ' + data.error);
    }
  </script>
</body>
</html>`;
}

/**
 * Starts (or joins) the shared `127.0.0.1` control panel using atomic exclusive
 * lock creation (`mcp-panel.lock`) and stale PID detection.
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

      // Check whether the existing leader is still alive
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

      // Live leader exists: join as a follower proxy
      try {
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as PanelMetadata;
        const bearerToken = readFileSync(meta.tokenPath, 'utf8').trim();
        return createFollowerProxy({
          baseUrl: `http://127.0.0.1:${meta.port}`,
          bearerToken,
          logger: options.logger,
        });
      } catch {
        // Leader is still finishing startup; brief wait and retry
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

  const sessionSecret = randomBytes(32).toString('hex');
  const queue = new ApprovalQueue();
  let boundPort = 0;

  const isAuthenticated = (req: IncomingMessage): boolean => {
    if (hasBearerToken(req.headers.authorization, bearerToken)) {
      return true;
    }
    const cookies = parseCookies(req.headers.cookie);
    return typeof cookies.brud_mcp_session === 'string'
      && constantTimeEquals(cookies.brud_mcp_session, sessionSecret);
  };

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

    // Browser approval link: validates single-use approval token and sets HttpOnly SameSite=Strict cookie
    if (url.pathname === '/approve') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
      }
      const approvalId = url.searchParams.get('id') ?? '';
      const token = url.searchParams.get('token') ?? '';
      const approval = queue.consumeOneTimeToken(approvalId, token);
      if (!approval) {
        sendJson(res, 401, { error: 'Invalid or expired approval token' });
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'set-cookie': `brud_mcp_session=${encodeURIComponent(sessionSecret)}; HttpOnly; SameSite=Strict; Path=/`,
      });
      res.end(renderApprovalHtml(approval));
      return;
    }

    // Never allow GET on approve/deny state-changing routes
    const actionMatch = /^\/api\/approvals\/([^/]+)\/(approve|deny)$/.exec(url.pathname);
    if (actionMatch && method === 'GET') {
      sendJson(res, 405, { error: 'Method not allowed; use POST' });
      return;
    }

    if (!isAuthenticated(req)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    if (url.pathname === '/api/state' && method === 'GET') {
      sendJson(res, 200, { approvals: queue.list(), logs: ctx.logger.list() });
      return;
    }

    if (url.pathname === '/api/approvals/create' && method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const created = queue.createPending({
          client: String(body.client ?? 'unknown'),
          tool: String(body.tool ?? 'unknown'),
          kind: String(body.kind ?? ''),
          operation: String(body.operation ?? ''),
          args: (typeof body.args === 'object' && body.args !== null && !Array.isArray(body.args))
            ? (body.args as Record<string, unknown>)
            : {},
          timeoutMs: typeof body.timeoutMs === 'number' ? body.timeoutMs : 120_000,
        });
        sendJson(res, 200, {
          ...created,
          approvalUrl: `http://127.0.0.1:${boundPort}/approve?id=${created.approvalId}&token=${created.oneTimeToken}`,
        });
      } catch (error: unknown) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : 'Bad request' });
      }
      return;
    }

    if (url.pathname === '/api/approvals/retry' && method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const tool = String(body.tool ?? '');
        const args = (typeof body.args === 'object' && body.args !== null && !Array.isArray(body.args))
          ? (body.args as Record<string, unknown>)
          : {};
        const match = queue.resolveRetry(tool, args);
        if (!match) {
          sendJson(res, 200, { match: null });
          return;
        }
        sendJson(res, 200, {
          match: {
            status: match.status,
            approvalId: match.approvalId,
            ...(match.oneTimeToken
              ? { approvalUrl: `http://127.0.0.1:${boundPort}/approve?id=${match.approvalId}&token=${match.oneTimeToken}` }
              : {}),
          },
        });
      } catch (error: unknown) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : 'Bad request' });
      }
      return;
    }

    const statusMatch = /^\/api\/approvals\/([^/]+)\/status$/.exec(url.pathname);
    if (statusMatch && method === 'GET') {
      const approvalId = statusMatch[1] ?? '';
      sendJson(res, 200, { status: queue.getStatus(approvalId) });
      return;
    }

    if (actionMatch && method === 'POST') {
      const approvalId = actionMatch[1] ?? '';
      const action = actionMatch[2] === 'approve' ? 'approved' : 'denied';
      const updated = queue.decide(approvalId, action);
      if (!updated) {
        sendJson(res, 404, { error: 'Approval not found' });
        return;
      }
      ctx.logger.record({
        client: updated.client,
        tool: updated.tool,
        decision: action,
      });
      sendJson(res, 200, updated);
      return;
    }

    if (url.pathname === '/api/logs' && method === 'POST') {
      try {
        const body = await readJsonBody(req);
        ctx.logger.record({
          client: String(body.client ?? 'unknown'),
          tool: String(body.tool ?? 'unknown'),
          decision: (body.decision as McpAuditLogEntry['decision']) ?? 'allow',
          ...(typeof body.detail === 'string' ? { detail: body.detail } : {}),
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
  chmodSync(ctx.metaPath, 0o600);

  const baseUrl = `http://127.0.0.1:${boundPort}`;
  let closed = false;

  return {
    isLeader: true,
    baseUrl,
    bearerToken,
    async createApproval(input) {
      const created = queue.createPending(input);
      return {
        approvalId: created.approvalId,
        approvalUrl: `${baseUrl}/approve?id=${created.approvalId}&token=${created.oneTimeToken}`,
        expiresAtMs: created.expiresAtMs,
      };
    },
    async getApprovalStatus(approvalId) {
      return queue.getStatus(approvalId);
    },
    async waitForApproval(approvalId) {
      return queue.waitForDecision(approvalId);
    },
    async decideApproval(approvalId, decision, reason) {
      return queue.decide(approvalId, decision, reason);
    },
    async resolveRetryApproval(input) {
      const match = queue.resolveRetry(input.tool, input.args);
      if (!match) {
        return null;
      }
      return {
        status: match.status,
        approvalId: match.approvalId,
        ...(match.oneTimeToken
          ? { approvalUrl: `http://127.0.0.1:${boundPort}/approve?id=${match.approvalId}&token=${match.oneTimeToken}` }
          : {}),
      };
    },
    consumeOneTimeToken(approvalId, token) {
      return queue.consumeOneTimeToken(approvalId, token);
    },
    async recordLog(entry) {
      ctx.logger.record(entry);
    },
    async listState() {
      return { approvals: queue.list(), logs: ctx.logger.list() };
    },
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      const deniedCount = queue.failAllOnLeaderExit();
      if (deniedCount > 0) {
        ctx.logger.record({
          client: 'panel-leader',
          tool: 'approval-queue',
          decision: 'denied',
          detail: `leader exited before approval (${deniedCount} pending denied)`,
        });
      }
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
    async createApproval(input) {
      const res = await fetch(`${ctx.baseUrl}/api/approvals/create`, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        throw new Error(`Shared panel createApproval failed: ${res.status}`);
      }
      const data = await res.json() as { approvalId: string; approvalUrl: string; expiresAtMs: number };
      return data;
    },
    async getApprovalStatus(approvalId) {
      try {
        const res = await fetch(`${ctx.baseUrl}/api/approvals/${approvalId}/status`, { headers });
        if (!res.ok) {
          return 'denied';
        }
        const data = await res.json() as { status: ApprovalStatus };
        return data.status;
      } catch {
        // Fail closed when leader is unreachable
        ctx.logger.record({
          client: 'panel-follower',
          tool: 'approval-queue',
          decision: 'denied',
          detail: 'leader exited before approval',
        });
        return 'denied';
      }
    },
    async waitForApproval(approvalId) {
      // Poll until decided or leader unreachable (fail closed)
      while (true) {
        const status = await this.getApprovalStatus(approvalId);
        if (status !== 'pending') {
          return status;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
    },
    async decideApproval(approvalId, decision) {
      const endpoint = decision === 'approved' ? 'approve' : 'deny';
      const res = await fetch(`${ctx.baseUrl}/api/approvals/${approvalId}/${endpoint}`, {
        method: 'POST',
        headers,
      });
      if (!res.ok) {
        return null;
      }
      return await res.json() as PendingApproval;
    },
    async resolveRetryApproval(input) {
      const res = await fetch(`${ctx.baseUrl}/api/approvals/retry`, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        return null;
      }
      const data = await res.json() as {
        match: { status: 'approved' | 'denied' | 'pending'; approvalId: string; approvalUrl?: string } | null;
      };
      return data.match;
    },
    consumeOneTimeToken() {
      return null;
    },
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
        return { approvals: [], logs: [] };
      }
      return await res.json() as { approvals: readonly PendingApproval[]; logs: readonly McpAuditLogEntry[] };
    },
    async close() {
      // Followers do not own the leader lock or HTTP server.
    },
  };
}
