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
import {
  CONNECT_CLIENTS,
  runBrudCall,
  runBrudCheck,
  runBrudConnect,
  runBrudDoctor,
  runBrudVerify,
  type CallInput,
  type CallResult,
  type CheckInput,
  type CheckResult,
  type ConnectClient,
  type ConnectInput,
  type ConnectResult,
  type DoctorInput,
  type DoctorResult,
  type VerifyInput,
  type VerifyResult,
} from './verify.js';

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

/** The MCP tool definition for `brud_check`. */
export const BRUD_CHECK_TOOL = {
  name: 'brud_check',
  description:
    'Run `brud check <config> --json`: boot the composition in a scratch kernel and return the findings checklist. Read-only.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory, or the composition file itself.',
      },
      options: {
        type: 'array',
        items: { type: 'string' },
        description: 'Composition options, each a key=value pair mirroring repeated --option flags.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_doctor`. */
export const BRUD_DOCTOR_TOOL = {
  name: 'brud_doctor',
  description:
    'Run `brud doctor <config> --json`: check this machine, the composition, and the daemon, and return the findings checklist. Read-only.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory, or the composition file itself.',
      },
      options: {
        type: 'array',
        items: { type: 'string' },
        description: 'Composition options, each a key=value pair mirroring repeated --option flags.',
      },
      home: {
        type: 'string',
        description: 'Daemon home directory, mirroring --home.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_call`. */
export const BRUD_CALL_TOOL = {
  name: 'brud_call',
  description:
    'Run `brud call <text|-> --json` to route one Brud document through the composition and return the route result. '
    + 'Supply text or a file; optional flags mirror the CLI.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory to run in (the CLI cwd).',
      },
      text: {
        type: 'string',
        description: 'Brud document text to route. Provide text or file.',
      },
      file: {
        type: 'string',
        description: 'Path to a Brud document file, mirroring --file. Provide text or file.',
      },
      config: {
        type: 'string',
        description: 'Composition path, mirroring --config.',
      },
      state: {
        type: 'string',
        description: 'Kernel state directory, mirroring --state.',
      },
      daemon: {
        type: 'boolean',
        description: 'Route through the daemon, mirroring --daemon.',
      },
      tier: {
        type: 'string',
        enum: ['ui', 'ai'],
        description: 'Daemon tier, mirroring --tier.',
      },
      home: {
        type: 'string',
        description: 'Daemon home directory, mirroring --home.',
      },
      capabilities: {
        type: 'array',
        items: { type: 'string' },
        description: 'Host capabilities, each mirroring one --cap flag.',
      },
      options: {
        type: 'array',
        items: { type: 'string' },
        description: 'Composition options, each a key=value pair mirroring repeated --option flags.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_connect`. */
export const BRUD_CONNECT_TOOL = {
  name: 'brud_connect',
  description:
    'Run `brud connect <client> --json` to register the BrudOS MCP server in an AI client config. '
    + 'Returns the client preset, written config path, mode, server name, and any backup path.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory to run in (the CLI cwd).',
      },
      client: {
        type: 'string',
        enum: [...CONNECT_CLIENTS],
        description: 'The client preset to configure.',
      },
      global: {
        type: 'boolean',
        description: 'Write the user-global client config instead of the project-local one.',
      },
      force: {
        type: 'boolean',
        description: 'Overwrite an existing entry that points at a different app.',
      },
      home: {
        type: 'string',
        description: 'Brud daemon home directory, mirroring --home.',
      },
      name: {
        type: 'string',
        description: 'Server entry name, mirroring --name.',
      },
      configFile: {
        type: 'string',
        description: 'Explicit client config file, mirroring --config-file.',
      },
      url: {
        type: 'string',
        description: 'HTTP MCP endpoint instead of stdio, mirroring --url.',
      },
      tokenFile: {
        type: 'string',
        description: 'Token file for HTTP mode, mirroring --token-file.',
      },
      config: {
        type: 'string',
        description: 'Composition path, mirroring --config.',
      },
    },
    required: ['path', 'client'],
    additionalProperties: false,
  },
} as const;

/** The MCP tool definition for `brud_verify`. */
export const BRUD_VERIFY_TOOL = {
  name: 'brud_verify',
  description:
    'Run `brud check` and `brud doctor` for one project and aggregate both checklists into a single pass/fail verdict '
    + 'with the failing items named. Read-only.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The project directory, or the composition file itself.',
      },
      options: {
        type: 'array',
        items: { type: 'string' },
        description: 'Composition options, each a key=value pair mirroring repeated --option flags.',
      },
      home: {
        type: 'string',
        description: 'Daemon home directory for doctor, mirroring --home.',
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
  BRUD_CHECK_TOOL,
  BRUD_DOCTOR_TOOL,
  BRUD_CALL_TOOL,
  BRUD_CONNECT_TOOL,
  BRUD_VERIFY_TOOL,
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
  readonly runCheck?: (input: CheckInput) => Promise<CheckResult>;
  readonly runDoctor?: (input: DoctorInput) => Promise<DoctorResult>;
  readonly runCall?: (input: CallInput) => Promise<CallResult>;
  readonly runConnect?: (input: ConnectInput) => Promise<ConnectResult>;
  readonly runVerify?: (input: VerifyInput) => Promise<VerifyResult>;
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

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`arguments.${key} must be a non-empty string`);
  }
  return value;
}

function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new Error(`arguments.${key} must be a boolean`);
  }
  return value;
}

function optionalStrings(args: Record<string, unknown>, key: string): string[] | undefined {
  const value = args[key];
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`arguments.${key} must be an array of strings`);
  }
  return value as string[];
}

function checkInput(args: Record<string, unknown>): CheckInput {
  const base = pathInput(args);
  const options = optionalStrings(args, 'options');
  return { ...base, ...(options === undefined ? {} : { options }) };
}

function doctorInput(args: Record<string, unknown>): DoctorInput {
  const check = checkInput(args);
  const home = optionalString(args, 'home');
  return { ...check, ...(home === undefined ? {} : { home }) };
}

function verifyInput(args: Record<string, unknown>): VerifyInput {
  return doctorInput(args);
}

function callInput(args: Record<string, unknown>): CallInput {
  const base = pathInput(args);
  const text = optionalString(args, 'text');
  const file = optionalString(args, 'file');
  if (text === undefined && file === undefined) {
    throw new Error('arguments.text or arguments.file is required');
  }

  const config = optionalString(args, 'config');
  const state = optionalString(args, 'state');
  const home = optionalString(args, 'home');
  const daemon = optionalBoolean(args, 'daemon');
  const capabilities = optionalStrings(args, 'capabilities');
  const options = optionalStrings(args, 'options');

  if (args.tier !== undefined && args.tier !== 'ui' && args.tier !== 'ai') {
    throw new Error('arguments.tier must be ui or ai');
  }

  return {
    ...base,
    ...(text === undefined ? {} : { text }),
    ...(file === undefined ? {} : { file }),
    ...(config === undefined ? {} : { config }),
    ...(state === undefined ? {} : { state }),
    ...(daemon === undefined ? {} : { daemon }),
    ...(args.tier === 'ui' || args.tier === 'ai' ? { tier: args.tier } : {}),
    ...(home === undefined ? {} : { home }),
    ...(capabilities === undefined ? {} : { capabilities }),
    ...(options === undefined ? {} : { options }),
  };
}

function connectInput(args: Record<string, unknown>): ConnectInput {
  const base = pathInput(args);
  if (typeof args.client !== 'string' || !(CONNECT_CLIENTS as readonly string[]).includes(args.client)) {
    throw new Error(`arguments.client must be one of ${CONNECT_CLIENTS.join(', ')}`);
  }

  const global = optionalBoolean(args, 'global');
  const force = optionalBoolean(args, 'force');
  const home = optionalString(args, 'home');
  const name = optionalString(args, 'name');
  const configFile = optionalString(args, 'configFile');
  const url = optionalString(args, 'url');
  const tokenFile = optionalString(args, 'tokenFile');
  const config = optionalString(args, 'config');

  return {
    ...base,
    client: args.client as ConnectClient,
    ...(global === undefined ? {} : { global }),
    ...(force === undefined ? {} : { force }),
    ...(home === undefined ? {} : { home }),
    ...(name === undefined ? {} : { name }),
    ...(configFile === undefined ? {} : { configFile }),
    ...(url === undefined ? {} : { url }),
    ...(tokenFile === undefined ? {} : { tokenFile }),
    ...(config === undefined ? {} : { config }),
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
    case BRUD_CHECK_TOOL.name:
      return toolResult(await (options.runCheck ?? runBrudCheck)(checkInput(args)));
    case BRUD_DOCTOR_TOOL.name:
      return toolResult(await (options.runDoctor ?? runBrudDoctor)(doctorInput(args)));
    case BRUD_CALL_TOOL.name:
      return toolResult(await (options.runCall ?? runBrudCall)(callInput(args)));
    case BRUD_CONNECT_TOOL.name:
      return toolResult(await (options.runConnect ?? runBrudConnect)(connectInput(args)));
    case BRUD_VERIFY_TOOL.name:
      return toolResult(await (options.runVerify ?? runBrudVerify)(verifyInput(args)));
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
