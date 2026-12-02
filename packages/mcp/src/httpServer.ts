import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { BrudKernel } from '@brud/kernel';
import { DEFAULT_MCP_CONFIG, loadMcpConfig, type BrudMcpConfig } from './config.js';
import { createEmbeddedKernelExecutor } from './daemonBridge.js';
import {
  hasBearerToken,
  isAllowedLocalhostHost,
  isAllowedLocalhostOrigin,
  loadOrCreateOwnerTokenFile,
} from './httpSecurity.js';
import { McpLogger } from './logger.js';
import { acquireSharedPanel, type SharedPanelHandle } from './panelServer.js';
import { createBrudMcpServer } from './server.js';

export interface ServeMcpHttpOptions {
  /** Path to `brud.mcp.json` (or directory), or an inline config object. */
  readonly config?: string | Partial<BrudMcpConfig>;
  /** Fixed port on `127.0.0.1` (defaults to ephemeral port `0`). */
  readonly port?: number;
  /** Path to the owner-only `0600` bearer token file. */
  readonly tokenPath?: string;
  /** Whether to start/join the shared localhost approval control panel (default: `true`). */
  readonly panel?: boolean;
  /** Fallback client label when request metadata does not specify `clientInfo.name`. */
  readonly clientLabel?: string;
  /** Minimal explicit kernel capabilities granted to the AI caller (defaults to `[]`). */
  readonly capabilities?: readonly string[];
  /** Explicit user identifier passed through to participants for single-user local apps (never defaults silently; see #25). */
  readonly actAsUser?: string;
  /** Send an optional OS desktop notification with the approval link when fallback approval is triggered (default: `false`). */
  readonly notify?: boolean;
  /** Directory used for default panel lock and token files (defaults to `config.home` or `.brud`). */
  readonly home?: string;
  readonly logger?: McpLogger;
}

export interface ServeMcpHttpHandle {
  readonly url: string;
  readonly tokenPath: string;
  readonly panelUrl?: string;
  close(): Promise<void>;
}

function resolveConfigOption(input: string | Partial<BrudMcpConfig> | undefined): BrudMcpConfig {
  if (input === undefined) {
    return loadMcpConfig(process.cwd());
  }
  if (typeof input === 'string') {
    return loadMcpConfig(input);
  }
  return {
    ...DEFAULT_MCP_CONFIG,
    ...input,
    risk: input.risk ?? DEFAULT_MCP_CONFIG.risk,
  };
}

async function toWebRequest(req: IncomingMessage, baseUrl: string): Promise<Request> {
  const url = new URL(req.url ?? '/mcp', baseUrl);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
    } else if (typeof value === 'string') {
      headers.set(key, value);
    }
  }

  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  let body: Buffer | undefined;
  if (hasBody) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    }
    body = Buffer.concat(chunks);
  }

  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body: new Uint8Array(body) } : {}),
  });
}

async function writeWebResponse(webRes: Response, nodeRes: ServerResponse): Promise<void> {
  const outHeaders: Record<string, string | string[]> = {};
  webRes.headers.forEach((value, key) => {
    const existing = outHeaders[key];
    if (existing === undefined) {
      outHeaders[key] = value;
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      outHeaders[key] = [existing, value];
    }
  });
  nodeRes.writeHead(webRes.status, outHeaders);

  if (!webRes.body) {
    nodeRes.end();
    return;
  }

  const nodeStream = Readable.fromWeb(webRes.body as unknown as import('node:stream/web').ReadableStream);
  await new Promise<void>((resolveStream, rejectStream) => {
    nodeStream.on('error', rejectStream);
    nodeRes.on('error', rejectStream);
    nodeRes.on('finish', resolveStream);
    nodeStream.pipe(nodeRes);
  });
}

/**
 * Serves MCP over Streamable HTTP (`127.0.0.1` only) directly from an embedded
 * `BrudKernel` inside the host application's process.
 */
export async function serveMcpHttp(
  kernel: BrudKernel,
  options: ServeMcpHttpOptions = {},
): Promise<ServeMcpHttpHandle> {
  const config = resolveConfigOption(options.config);
  const home = resolve(options.home ?? config.home ?? join(process.cwd(), '.brud'));
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const tokenPath = resolve(options.tokenPath ?? join(home, 'mcp-http.token'));
  const portMetaPath = join(home, 'mcp-http.json');
  const bearerToken = loadOrCreateOwnerTokenFile(tokenPath);
  const logger = options.logger ?? new McpLogger();
  const executor = createEmbeddedKernelExecutor(kernel, options.capabilities ?? []);

  let persistedPort: number | undefined;
  if (options.port === undefined && existsSync(portMetaPath)) {
    try {
      const rawMeta = JSON.parse(readFileSync(portMetaPath, 'utf8')) as { port?: unknown };
      if (typeof rawMeta.port === 'number' && Number.isInteger(rawMeta.port) && rawMeta.port > 0) {
        persistedPort = rawMeta.port;
      }
    } catch {
      persistedPort = undefined;
    }
  }
  const desiredPort = options.port ?? persistedPort ?? 0;

  let panelHandle: SharedPanelHandle | undefined;
  if (options.panel !== false) {
    panelHandle = await acquireSharedPanel({ home, logger });
  }

  const warnedUndeclaredOps = new Set<string>();
  const mcpHandler = createMcpHandler(() => createBrudMcpServer({
    config,
    executor,
    panel: panelHandle,
    logger,
    defaultClientName: options.clientLabel ?? config.name,
    actAsUser: options.actAsUser,
    notify: options.notify,
    warnedUndeclaredOps,
  }));

  let boundPort = 0;

  const httpServer = createServer(async (req, res) => {
    if (!isAllowedLocalhostHost(req.headers.host, boundPort)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Forbidden host header' }));
      return;
    }
    if (!isAllowedLocalhostOrigin(req.headers.origin, boundPort)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Forbidden origin header' }));
      return;
    }
    if (!hasBearerToken(req.headers.authorization, bearerToken)) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    const parsedUrl = new URL(req.url ?? '/', `http://127.0.0.1:${boundPort}`);
    if (parsedUrl.pathname !== '/mcp') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    try {
      const webReq = await toWebRequest(req, `http://127.0.0.1:${boundPort}`);
      const webRes = await mcpHandler.fetch(webReq);
      await writeWebResponse(webRes, res);
    } catch (error: unknown) {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Internal error' }));
      } else {
        res.end();
      }
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    httpServer.once('error', (error: NodeJS.ErrnoException) => {
      void (async () => {
        if (panelHandle) {
          await panelHandle.close();
        }
        await executor.close();
        if (error.code === 'EADDRINUSE') {
          rejectListen(
            new Error(
              `MCP HTTP port ${desiredPort} in "${home}" is already in use. `
              + `Stop the conflicting process, pass a different port, or remove "${portMetaPath}" to pick a new port.`,
            ),
          );
          return;
        }
        rejectListen(error);
      })();
    });
    httpServer.listen(desiredPort, '127.0.0.1', () => {
      const addr = httpServer.address();
      if (addr && typeof addr === 'object') {
        boundPort = addr.port;
      }
      resolveListen();
    });
  });

  if (options.port === undefined && boundPort > 0) {
    writeFileSync(portMetaPath, `${JSON.stringify({ port: boundPort })}\n`, { encoding: 'utf8', mode: 0o600 });
    chmodSync(portMetaPath, 0o600);
  }

  const url = `http://127.0.0.1:${boundPort}/mcp`;
  let closed = false;

  return {
    url,
    tokenPath,
    ...(panelHandle ? { panelUrl: panelHandle.baseUrl } : {}),
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      await mcpHandler.close();
      httpServer.closeAllConnections?.();
      await new Promise<void>((resolveClose) => httpServer.close(() => resolveClose()));
      if (panelHandle) {
        await panelHandle.close();
      }
      await executor.close();
    },
  };
}
