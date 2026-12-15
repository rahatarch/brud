import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { runBrudInit, type BrudInitInput, type BrudInitResult } from './brud-init.js';

/** The agent's package version, reported in the MCP handshake. */
export const AGENT_VERSION = '0.1.0';

/** The MCP tool definition advertised by `tools/list`. */
export const BRUD_INIT_TOOL = {
  name: 'brud_init',
  description:
    'Scaffold a BrudOS project non-interactively with `brud init`, then create the agent-owned .brudos/ state directory. '
    + 'Returns the project name, files, whether brud.config.json was written, and where the state lives.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory to initialize. Relative paths resolve against the agent process cwd.',
      },
      kind: {
        type: 'boolean',
        description: 'Scaffold a participant that owns a kind (brud init --kind).',
      },
      guest: {
        type: 'boolean',
        description: 'Scaffold a caged guest participant (brud init --guest).',
      },
      language: {
        type: 'string',
        enum: ['as', 'js', 'ts'],
        description: 'Guest language (only with guest).',
      },
      install: {
        type: 'boolean',
        description: 'Run npm install. Defaults to false so the tool does not reach the network unless asked.',
      },
      packageManager: {
        type: 'string',
        enum: ['npm'],
        description: 'Fixed to npm.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
} as const;

/** A JSON-RPC 2.0 request, response, or notification. */
export interface JsonRpcMessage {
  readonly jsonrpc: '2.0';
  readonly id?: string | number | null;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

/** What the server needs to dispatch a tool call. */
export interface AgentServerOptions {
  readonly runInit?: (input: BrudInitInput) => Promise<BrudInitResult>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function textResult(result: BrudInitResult): Record<string, unknown> {
  return {
    content: [{ type: 'text', text: JSON.stringify(result) }],
    structuredContent: result,
    ...(result.ok ? {} : { isError: true }),
  };
}

function argumentsOf(params: unknown): BrudInitInput {
  if (!isRecord(params) || !isRecord(params.arguments)) {
    throw new Error('tools/call requires an arguments object');
  }

  const args = params.arguments;
  if (typeof args.path !== 'string' || args.path.length === 0) {
    throw new Error('arguments.path must be a non-empty string');
  }

  return {
    path: args.path,
    ...(typeof args.kind === 'boolean' ? { kind: args.kind } : {}),
    ...(typeof args.guest === 'boolean' ? { guest: args.guest } : {}),
    ...(args.language === 'as' || args.language === 'js' || args.language === 'ts' ? { language: args.language } : {}),
    ...(typeof args.install === 'boolean' ? { install: args.install } : {}),
    ...(args.packageManager === 'npm' ? { packageManager: 'npm' as const } : {}),
  };
}

/**
 * Handles one decoded JSON-RPC message. Returns the response to write, or
 * `null` for a notification (no id).
 */
export async function handleMessage(message: JsonRpcMessage, options: AgentServerOptions = {}): Promise<JsonRpcMessage | null> {
  const isNotification = message.id === undefined;
  const id = message.id ?? null;
  const respond = (result: unknown): JsonRpcMessage => ({ jsonrpc: '2.0', id, result });
  const fail = (code: number, text: string): JsonRpcMessage => ({ jsonrpc: '2.0', id, error: { code, message: text } });

  if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return fail(-32600, 'Invalid Request');
  }

  switch (message.method) {
    case 'initialize': {
      const requested = isRecord(message.params) && typeof message.params.protocolVersion === 'string'
        ? message.params.protocolVersion
        : '2025-06-18';

      return respond({
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'brud-agent', version: AGENT_VERSION },
      });
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return respond({});
    case 'tools/list':
      return respond({ tools: [BRUD_INIT_TOOL] });
    case 'tools/call': {
      if (!isRecord(message.params) || typeof message.params.name !== 'string') {
        return fail(-32602, 'Invalid params: tools/call requires a tool name');
      }

      if (message.params.name !== BRUD_INIT_TOOL.name) {
        return respond({
          content: [{ type: 'text', text: `Unknown tool: ${message.params.name}` }],
          isError: true,
        });
      }

      let input: BrudInitInput;
      try {
        input = argumentsOf(message.params);
      } catch (error: unknown) {
        return respond({
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Invalid arguments' }],
          isError: true,
        });
      }

      const runInit = options.runInit ?? runBrudInit;
      const result = await runInit(input);
      return respond(textResult(result));
    }
    default:
      return isNotification ? null : fail(-32601, `Method not found: ${message.method}`);
  }
}

/** Decodes one line, dispatches it, and returns the line to write (or undefined for a notification). */
export async function handleLine(line: string, options: AgentServerOptions = {}): Promise<string | undefined> {
  let message: JsonRpcMessage;
  try {
    message = JSON.parse(line) as JsonRpcMessage;
  } catch {
    return JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }

  const response = await handleMessage(message, options);
  return response === null ? undefined : JSON.stringify(response);
}

/** Serves MCP over newline-delimited JSON-RPC on stdin/stdout. */
export async function serveStdio(options: AgentServerOptions & { readonly stdin?: Readable; readonly stdout?: Writable } = {}): Promise<void> {
  const input = options.stdin ?? process.stdin;
  const output = options.stdout ?? process.stdout;
  const lines = createInterface({ input, terminal: false });

  for await (const line of lines) {
    if (line.trim() === '') {
      continue;
    }

    const response = await handleLine(line, options);
    if (response !== undefined) {
      output.write(`${response}\n`);
    }
  }
}
