import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { runBrudInit, type BrudInitInput, type BrudInitResult } from './brud-init.js';
import {
  runBrudAnalyze,
  runBrudGraphRead,
  runBrudJudgeSave,
  type AnalyzeInput,
  type AnalyzeResult,
  type GraphReadInput,
  type GraphReadResult,
  type JudgeSaveInput,
  type JudgeSaveResult,
} from './understand.js';
import {
  runBrudListExposed,
  runBrudWrap,
  type ListExposedInput,
  type ListExposedResult,
  type WrapInput,
  type WrapResult,
} from './expose.js';
import { runBrudInspect, type InspectInput, type InspectResult } from './inspect.js';

/** The agent's package version, reported in the MCP handshake. */
export const AGENT_VERSION = '0.1.0';

/** The MCP tool definition for `brud_init`. */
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

/** The MCP tool definition for `brud_analyze`. */
export const BRUD_ANALYZE_TOOL = {
  name: 'brud_analyze',
  description:
    'Build a code graph with Graphify, compress it to nodes and edges, and slice it into numbered groups stored under .brudos/graph/. '
    + 'Returns the total node count, group count, and group size.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory to analyze.',
      },
      groupSize: {
        type: 'integer',
        minimum: 1,
        description: 'Nodes per group. Defaults to 500.',
      },
      refresh: {
        type: 'boolean',
        description: 'Rebuild the graph even when a cached one exists.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_graph_read`. */
export const BRUD_GRAPH_READ_TOOL = {
  name: 'brud_graph_read',
  description:
    'Return one numbered group of the compressed graph and mark it read. Set skip=true to mark the group skipped without returning it. '
    + 'Skipping satisfies the brud_judge_save gate.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory that was analyzed.',
      },
      group: {
        type: 'integer',
        minimum: 1,
        description: 'The group serial to read.',
      },
      skip: {
        type: 'boolean',
        description: 'Mark the group skipped instead of reading it.',
      },
    },
    required: ['path', 'group'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_judge_save`. */
export const BRUD_JUDGE_SAVE_TOOL = {
  name: 'brud_judge_save',
  description:
    'Persist the AI judgments for symbols once every graph group has been read or skipped. '
    + 'Each saved entry records the decision and a content hash for staleness detection.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory that was analyzed.',
      },
      judgments: {
        type: 'array',
        description: 'The judgments to save.',
        items: {
          type: 'object',
          properties: {
            operation: { type: 'string', description: 'The symbol or operation name.' },
            file: { type: 'string', description: 'The file the symbol lives in, relative to the project.' },
            decision: { type: 'string', enum: ['expose', 'internal', 'skip'] },
            reason: { type: 'string', description: 'Why this decision was made.' },
          },
          required: ['operation', 'file', 'decision'],
          additionalProperties: false,
        },
      },
    },
    required: ['path', 'judgments'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_wrap`. */
export const BRUD_WRAP_TOOL = {
  name: 'brud_wrap',
  description:
    'Translate the expose decisions in .brudos/judgments.json into a kind.operation allow-list and run `brud wrap --mcp --allow-list --json`, '
    + 'writing brud.mcp.json. No expose decisions means no wrap run.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory that was analyzed and judged.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_list_exposed`. */
export const BRUD_LIST_EXPOSED_TOOL = {
  name: 'brud_list_exposed',
  description:
    'Read the written brud.mcp.json and composition and report what is exposed: operation key, derived tool name, risk level, '
    + 'hide/expose policy, and default risk. Read-only.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory to inspect.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_inspect`. */
export const BRUD_INSPECT_TOOL = {
  name: 'brud_inspect',
  description:
    'Run `brud inspect <config> --json` and return the project participants, kinds, and package exposures, '
    + 'optionally probing each exposure with one or more capabilities. Read-only.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory, or the composition file itself.',
      },
      capabilities: {
        type: 'array',
        items: { type: 'string' },
        description: 'Capabilities to probe, mirroring repeated --cap flags.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
} as const;

/** Every tool the server advertises. */
export const BRUD_TOOLS = [
  BRUD_INIT_TOOL,
  BRUD_ANALYZE_TOOL,
  BRUD_GRAPH_READ_TOOL,
  BRUD_JUDGE_SAVE_TOOL,
  BRUD_WRAP_TOOL,
  BRUD_LIST_EXPOSED_TOOL,
  BRUD_INSPECT_TOOL,
] as const;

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
  readonly runAnalyze?: (input: AnalyzeInput) => Promise<AnalyzeResult>;
  readonly runGraphRead?: (input: GraphReadInput) => Promise<GraphReadResult>;
  readonly runJudgeSave?: (input: JudgeSaveInput) => Promise<JudgeSaveResult>;
  readonly runWrap?: (input: WrapInput) => Promise<WrapResult>;
  readonly runListExposed?: (input: ListExposedInput) => Promise<ListExposedResult>;
  readonly runInspect?: (input: InspectInput) => Promise<InspectResult>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toolResult(result: { readonly ok: boolean }): Record<string, unknown> {
  return {
    content: [{ type: 'text', text: JSON.stringify(result) }],
    structuredContent: result,
    ...(result.ok ? {} : { isError: true }),
  };
}

function toolArguments(params: unknown): Record<string, unknown> {
  if (!isRecord(params) || !isRecord(params.arguments)) {
    throw new Error('tools/call requires an arguments object');
  }
  return params.arguments;
}

function initInput(args: Record<string, unknown>): BrudInitInput {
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

function analyzeInput(args: Record<string, unknown>): AnalyzeInput {
  if (typeof args.path !== 'string' || args.path.length === 0) {
    throw new Error('arguments.path must be a non-empty string');
  }
  if (args.groupSize !== undefined && (typeof args.groupSize !== 'number' || !Number.isInteger(args.groupSize))) {
    throw new Error('arguments.groupSize must be an integer');
  }
  if (args.refresh !== undefined && typeof args.refresh !== 'boolean') {
    throw new Error('arguments.refresh must be a boolean');
  }

  return {
    path: args.path,
    ...(typeof args.groupSize === 'number' ? { groupSize: args.groupSize } : {}),
    ...(typeof args.refresh === 'boolean' ? { refresh: args.refresh } : {}),
  };
}

function graphReadInput(args: Record<string, unknown>): GraphReadInput {
  if (typeof args.path !== 'string' || args.path.length === 0) {
    throw new Error('arguments.path must be a non-empty string');
  }
  if (typeof args.group !== 'number' || !Number.isInteger(args.group)) {
    throw new Error('arguments.group must be an integer');
  }
  if (args.skip !== undefined && typeof args.skip !== 'boolean') {
    throw new Error('arguments.skip must be a boolean');
  }

  return {
    path: args.path,
    group: args.group,
    ...(typeof args.skip === 'boolean' ? { skip: args.skip } : {}),
  };
}

function judgeSaveInput(args: Record<string, unknown>): JudgeSaveInput {
  if (typeof args.path !== 'string' || args.path.length === 0) {
    throw new Error('arguments.path must be a non-empty string');
  }
  if (!Array.isArray(args.judgments)) {
    throw new Error('arguments.judgments must be an array');
  }

  const judgments = args.judgments.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.operation !== 'string' || typeof entry.file !== 'string') {
      throw new Error(`arguments.judgments[${String(index)}] needs operation and file strings`);
    }
    if (entry.decision !== 'expose' && entry.decision !== 'internal' && entry.decision !== 'skip') {
      throw new Error(`arguments.judgments[${String(index)}].decision must be expose, internal, or skip`);
    }
    if (entry.reason !== undefined && typeof entry.reason !== 'string') {
      throw new Error(`arguments.judgments[${String(index)}].reason must be a string`);
    }

    return {
      operation: entry.operation,
      file: entry.file,
      decision: entry.decision,
      ...(typeof entry.reason === 'string' ? { reason: entry.reason } : {}),
    } as const;
  });

  return { path: args.path, judgments };
}

function pathInput(args: Record<string, unknown>): { readonly path: string } {
  if (typeof args.path !== 'string' || args.path.length === 0) {
    throw new Error('arguments.path must be a non-empty string');
  }
  return { path: args.path };
}

function inspectInput(args: Record<string, unknown>): InspectInput {
  const base = pathInput(args);
  if (args.capabilities !== undefined && (!Array.isArray(args.capabilities) || args.capabilities.some((item) => typeof item !== 'string'))) {
    throw new Error('arguments.capabilities must be an array of strings');
  }
  return {
    ...base,
    ...(Array.isArray(args.capabilities) ? { capabilities: args.capabilities as string[] } : {}),
  };
}

async function dispatchTool(name: string, args: Record<string, unknown>, options: AgentServerOptions): Promise<Record<string, unknown>> {
  switch (name) {
    case BRUD_INIT_TOOL.name:
      return toolResult(await (options.runInit ?? runBrudInit)(initInput(args)));
    case BRUD_ANALYZE_TOOL.name:
      return toolResult(await (options.runAnalyze ?? runBrudAnalyze)(analyzeInput(args)));
    case BRUD_GRAPH_READ_TOOL.name:
      return toolResult(await (options.runGraphRead ?? runBrudGraphRead)(graphReadInput(args)));
    case BRUD_JUDGE_SAVE_TOOL.name:
      return toolResult(await (options.runJudgeSave ?? runBrudJudgeSave)(judgeSaveInput(args)));
    case BRUD_WRAP_TOOL.name:
      return toolResult(await (options.runWrap ?? runBrudWrap)(pathInput(args)));
    case BRUD_LIST_EXPOSED_TOOL.name:
      return toolResult(await (options.runListExposed ?? runBrudListExposed)(pathInput(args)));
    case BRUD_INSPECT_TOOL.name:
      return toolResult(await (options.runInspect ?? runBrudInspect)(inspectInput(args)));
    default:
      return {
        content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        isError: true,
      };
  }
}

/** Handles one decoded JSON-RPC message. Returns the response to write, or `null` for a notification. */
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
      return respond({ tools: BRUD_TOOLS });
    case 'tools/call': {
      if (!isRecord(message.params) || typeof message.params.name !== 'string') {
        return fail(-32602, 'Invalid params: tools/call requires a tool name');
      }

      let args: Record<string, unknown>;
      try {
        args = toolArguments(message.params);
      } catch (error: unknown) {
        return respond({
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Invalid arguments' }],
          isError: true,
        });
      }

      try {
        return respond(await dispatchTool(message.params.name, args, options));
      } catch (error: unknown) {
        return respond({
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Invalid arguments' }],
          isError: true,
        });
      }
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
