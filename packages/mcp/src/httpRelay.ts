import { existsSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

export interface StdioHttpRelayOptions {
  readonly url: string;
  readonly home?: string;
  readonly tokenPath?: string;
  readonly appName?: string;
  readonly stdin?: NodeJS.ReadableStream;
  readonly stdout?: NodeJS.WritableStream;
  readonly stderr?: NodeJS.WritableStream;
}

export interface StdioHttpRelayHandle {
  readonly exitedImmediately: boolean;
  readonly done: Promise<void>;
  close(): Promise<void>;
}

function readPersistedToken(tokenPath: string): string | undefined {
  if (!existsSync(tokenPath)) {
    return undefined;
  }
  const token = readFileSync(tokenPath, 'utf8').trim();
  return token.length > 0 ? token : undefined;
}

function checkTcpReachable(targetUrl: URL): Promise<boolean> {
  const port = Number(targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80));
  const host = targetUrl.hostname || '127.0.0.1';
  return new Promise((resolveReachable) => {
    const socket = createConnection({ host, port });
    const done = (ok: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolveReachable(ok);
    };
    socket.setTimeout(1_000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

function writeJsonRpcLine(stdout: NodeJS.WritableStream, message: unknown): void {
  stdout.write(`${JSON.stringify(message)}\n`);
}

async function emitSseMessages(body: ReadableStream<Uint8Array>, stdout: NodeJS.WritableStream): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf('\n');
    while (idx !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (line.startsWith('data:')) {
        const data = line.slice(5).trim();
        if (data.length > 0) {
          try {
            const parsed: unknown = JSON.parse(data);
            writeJsonRpcLine(stdout, parsed);
          } catch {
            // Ignore non-JSON SSE keep-alive/comments
          }
        }
      }
      idx = buffer.indexOf('\n');
    }
  }
}

/**
 * Pure stdio-to-Streamable-HTTP relay. Forwards every JSON-RPC request/notification
 * verbatim to `serveMcpHttp` without local policy logic, reads `<home>/mcp-http.token`
 * without ever logging it, writes only JSON-RPC to `stdout`, and reconnects on restart.
 */
export async function startStdioHttpRelay(options: StdioHttpRelayOptions): Promise<StdioHttpRelayHandle> {
  const targetUrl = new URL(options.url);
  const home = resolve(options.home ?? join(process.cwd(), '.brud'));
  const tokenPath = resolve(options.tokenPath ?? join(home, 'mcp-http.token'));
  const appName = options.appName ?? 'Cresco';
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;

  const initialToken = readPersistedToken(tokenPath);
  const reachable = initialToken ? await checkTcpReachable(targetUrl) : false;
  if (!initialToken || !reachable) {
    stderr.write(`${appName} is not running. Start ${appName} first, then restart your MCP client.\n`);
    return {
      exitedImmediately: true,
      done: Promise.resolve(),
      async close() {},
    };
  }

  let closed = false;
  let lastProtocolVersion = '2025-11-25';
  let mcpSessionId: string | undefined;

  const rl = createInterface({ input: stdin, crlfDelay: Infinity });

  const forwardLine = async (rawLine: string): Promise<void> => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      return;
    }

    let msg: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return;
      }
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const params = (typeof msg.params === 'object' && msg.params !== null && !Array.isArray(msg.params))
      ? (msg.params as Record<string, unknown>)
      : undefined;
    const meta = (params && typeof params._meta === 'object' && params._meta !== null)
      ? (params._meta as Record<string, unknown>)
      : undefined;

    const modernPv = meta?.['io.modelcontextprotocol/protocolVersion'];
    if (typeof modernPv === 'string') {
      lastProtocolVersion = modernPv;
    } else if (msg.method === 'initialize' && typeof params?.protocolVersion === 'string') {
      lastProtocolVersion = params.protocolVersion;
    }

    const token = readPersistedToken(tokenPath);
    if (!token) {
      stderr.write(`${appName} is not running. Start ${appName} first, then restart your MCP client.\n`);
      if (msg.id !== undefined) {
        writeJsonRpcLine(stdout, {
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32000, message: `${appName} is not running. Start ${appName} first.` },
        });
      }
      return;
    }

    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      connection: 'close',
      'MCP-Protocol-Version': lastProtocolVersion,
    };
    if (typeof msg.method === 'string') {
      headers['Mcp-Method'] = msg.method;
      if (msg.method === 'tools/call' && typeof params?.name === 'string') {
        headers['Mcp-Name'] = params.name;
      }
    }
    if (mcpSessionId) {
      headers['mcp-session-id'] = mcpSessionId;
    }

    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: trimmed,
      });

      const returnedSessionId = res.headers.get('mcp-session-id');
      if (returnedSessionId) {
        mcpSessionId = returnedSessionId;
      }

      if (res.status === 202 || res.status === 204) {
        return;
      }

      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/event-stream') && res.body) {
        await emitSseMessages(res.body, stdout);
        return;
      }

      const text = (await res.text()).trim();
      if (!text) {
        return;
      }
      const responseJson: unknown = JSON.parse(text);
      if (Array.isArray(responseJson)) {
        for (const item of responseJson) {
          writeJsonRpcLine(stdout, item);
        }
      } else {
        writeJsonRpcLine(stdout, responseJson);
      }
    } catch {
      stderr.write(`${appName} is not running. Start ${appName} first, then restart your MCP client.\n`);
      if (msg.id !== undefined) {
        writeJsonRpcLine(stdout, {
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32000, message: `${appName} is not running. Start ${appName} first.` },
        });
      }
    }
  };

  let chain = Promise.resolve();
  const donePromise = new Promise<void>((resolveDone) => {
    rl.on('line', (line) => {
      if (closed) {
        return;
      }
      chain = chain.then(() => forwardLine(line)).catch(() => {});
    });
    rl.once('close', () => {
      void chain.finally(() => resolveDone());
    });
  });

  return {
    exitedImmediately: false,
    done: donePromise,
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      rl.close();
      await chain;
    },
  };
}
