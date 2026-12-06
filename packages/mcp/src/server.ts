import {
  CLIENT_INFO_META_KEY,
  Server,
  type ServerContext,
} from '@modelcontextprotocol/server';
import { serveStdio, type StdioServerHandle } from '@modelcontextprotocol/server/stdio';
import { resolve } from 'node:path';
import type { BrudMcpConfig } from './config.js';
import {
  PRIVATE_REFUSAL_MESSAGE,
  createDaemonExecutor,
  type KernelExecutor,
} from './daemonBridge.js';
import { createEmbeddedKernelExecutor, type EmbeddedKernel } from './embedded.js';
import { McpLogger } from './logger.js';
import { mapKindsToMcpTools, type MappedMcpTool } from './mapper.js';
import { acquireSharedPanel, type SharedPanelHandle } from './panelServer.js';
import { serializeBrudCall } from './serializer.js';

export interface BrudMcpServerOptions {
  readonly config: BrudMcpConfig;
  readonly executor?: KernelExecutor;
  readonly home?: string;
  readonly panel?: SharedPanelHandle;
  readonly logger?: McpLogger;
  readonly defaultClientName?: string;
  /** Explicit user identifier passed through to participants (never defaulted silently). */
  readonly actAsUser?: string;
}

function readClientName(ctx: ServerContext, server: Server, fallback: string): string {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  const envelopeClient = (envelope?.[CLIENT_INFO_META_KEY] ?? envelope?.clientInfo) as { name?: unknown } | undefined;
  if (envelopeClient && typeof envelopeClient.name === 'string' && envelopeClient.name.trim().length > 0) {
    return envelopeClient.name.trim();
  }
  const legacyClient = server.getClientVersion?.();
  if (legacyClient && typeof legacyClient.name === 'string' && legacyClient.name.trim().length > 0) {
    return legacyClient.name.trim();
  }
  return fallback;
}

function stripUserIdFromSchema(inputSchema: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const schema: Record<string, unknown> = { ...inputSchema };
  if (typeof schema.properties === 'object' && schema.properties !== null && !Array.isArray(schema.properties)) {
    const props = { ...(schema.properties as Record<string, unknown>) };
    delete props.userId;
    schema.properties = props;
  }
  if (Array.isArray(schema.required)) {
    schema.required = schema.required.filter((k) => k !== 'userId');
  }
  return schema;
}

/**
 * Creates one configured `@modelcontextprotocol/server` `Server` instance
 * wired to a BrudOS `KernelExecutor` and read-only activity log panel.
 */
export function createBrudMcpServer(options: {
  readonly config: BrudMcpConfig;
  readonly executor: KernelExecutor;
  readonly panel?: SharedPanelHandle;
  readonly logger: McpLogger;
  readonly defaultClientName?: string;
  readonly actAsUser?: string;
  readonly warnedUndeclaredOps?: Set<string>;
}): Server {
  const server = new Server(
    { name: options.config.name, version: '0.0.1' },
    {
      capabilities: {
        tools: { listChanged: true },
      },
      cacheHints: {
        'tools/list': { ttlMs: options.config.ttlMs, cacheScope: 'private' },
      },
    },
  );

  let cachedTools: readonly MappedMcpTool[] = [];
  const warnedUndeclared = options.warnedUndeclaredOps ?? new Set<string>();

  async function refreshTools(): Promise<readonly MappedMcpTool[]> {
    const kinds = await options.executor.listKinds();
    cachedTools = mapKindsToMcpTools(kinds, options.config);
    const newlyUndeclared = cachedTools
      .filter((t) => t.risk !== 'block' && !t.hasDeclaredInputSchema && !warnedUndeclared.has(t.name))
      .map((t) => t.name);
    if (newlyUndeclared.length > 0) {
      for (const name of newlyUndeclared) {
        warnedUndeclared.add(name);
      }
      await logDecision(options, {
        client: options.defaultClientName ?? options.config.name,
        tool: newlyUndeclared.join(', '),
        decision: 'warn',
        detail: "AI clients can't see this operation's fields; declare an input schema for best results.",
      });
    }
    return cachedTools;
  }

  server.setRequestHandler('tools/list', async () => {
    const tools = await refreshTools();
    return {
      tools: tools
        .filter((tool) => tool.risk !== 'block')
        .map((tool) => {
          const baseSchema: Record<string, unknown> = { type: 'object' as const, ...(tool.inputSchema as Record<string, unknown>) };
          const schema = options.actAsUser ? stripUserIdFromSchema(baseSchema) : baseSchema;
          return {
            name: tool.name,
            description: tool.description,
            inputSchema: schema as { type: 'object'; [key: string]: unknown },
            ...(tool.outputSchema ? { outputSchema: { type: 'object' as const, ...(tool.outputSchema as Record<string, unknown>) } } : {}),
            ...(tool.annotations ? { annotations: { ...tool.annotations } } : {}),
          };
        }),
    };
  });

  server.setRequestHandler('tools/call', async (request, ctx) => {
    const clientName = readClientName(ctx, server, options.defaultClientName ?? 'ai-client');
    const toolName = request.params.name;
    const rawArgs = (request.params.arguments ?? {}) as Record<string, unknown>;

    const tools = cachedTools.length > 0 ? cachedTools : await refreshTools();
    const tool = tools.find((t) => t.name === toolName);
    if (!tool) {
      await logDecision(options, { client: clientName, tool: toolName, decision: 'error', detail: 'unknown tool' });
      return {
        isError: true,
        resultType: 'complete',
        content: [{ type: 'text', text: `Unknown tool: ${toolName}` }],
      };
    }

    const rawArgsForLog = Object.keys(rawArgs).length > 0 ? rawArgs : undefined;

    if (tool.risk === 'block') {
      await logDecision(options, {
        client: clientName,
        tool: toolName,
        decision: 'blocked',
        detail: 'blocked by policy',
        ...(rawArgsForLog ? { args: rawArgsForLog } : {}),
      });
      return {
        isError: true,
        resultType: 'complete',
        content: [{ type: 'text', text: PRIVATE_REFUSAL_MESSAGE }],
      };
    }

    const effectiveOp = tool.isOpenKind
      ? String(rawArgs.operation ?? '')
      : tool.operation;
    const effectiveArgs = tool.isOpenKind
      ? ((typeof rawArgs.params === 'object' && rawArgs.params !== null && !Array.isArray(rawArgs.params))
        ? (rawArgs.params as Record<string, unknown>)
        : {})
      : rawArgs;

    // Reject AI-supplied userId when actAsUser is configured so the caller can never spoof another user
    if (options.actAsUser && Object.prototype.hasOwnProperty.call(effectiveArgs, 'userId')) {
      await logDecision(options, {
        client: clientName,
        tool: toolName,
        decision: 'refused',
        detail: 'AI client attempted to supply userId while actAsUser is enforced',
      });
      return {
        isError: true,
        resultType: 'complete',
        content: [{ type: 'text', text: PRIVATE_REFUSAL_MESSAGE }],
      };
    }

    // Validate and serialize before routing so poisoned inputs never reach the kernel
    let brudText: string;
    try {
      const injectedParams = options.actAsUser ? { userId: options.actAsUser } : undefined;
      const sanitizedSchema = options.actAsUser && tool.inputSchema
        ? stripUserIdFromSchema(tool.inputSchema as Record<string, unknown>)
        : tool.inputSchema;
      brudText = serializeBrudCall(
        tool.kind,
        effectiveOp,
        effectiveArgs,
        tool.isOpenKind ? undefined : sanitizedSchema,
        injectedParams,
      );
    } catch (error: unknown) {
      await logDecision(options, {
        client: clientName,
        tool: toolName,
        decision: 'error',
        detail: error instanceof Error ? error.message : 'invalid arguments',
      });
      return {
        isError: true,
        resultType: 'complete',
        content: [{ type: 'text', text: error instanceof Error ? error.message : 'Invalid tool arguments' }],
      };
    }

    const routed = await options.executor.routeOne(brudText);
    if (!routed.ok) {
      await logDecision(options, {
        client: clientName,
        tool: toolName,
        decision: 'refused',
        detail: routed.internalReason,
        ...(rawArgsForLog ? { args: rawArgsForLog } : {}),
      });
      return {
        isError: true,
        resultType: 'complete',
        content: [{ type: 'text', text: routed.privateError ?? PRIVATE_REFUSAL_MESSAGE }],
      };
    }

    await logDecision(options, {
      client: clientName,
      tool: toolName,
      decision: tool.risk,
      ...(rawArgsForLog ? { args: rawArgsForLog } : {}),
    });

    return {
      content: [{ type: 'text', text: JSON.stringify(routed.value ?? null) }],
      ...(routed.value !== undefined && typeof routed.value === 'object' && routed.value !== null && !Array.isArray(routed.value)
        ? { structuredContent: routed.value as Record<string, unknown> }
        : {}),
    };
  });

  return server;
}

async function logDecision(
  options: { readonly panel?: SharedPanelHandle; readonly logger: McpLogger },
  entry: Parameters<McpLogger['record']>[0],
): Promise<void> {
  if (options.panel) {
    await options.panel.recordLog(entry);
  } else {
    options.logger.record(entry);
  }
}

/**
 * Starts `@brud/mcp` over stdio backed by `@brud/daemon` (tier `'ai'`).
 */
export async function startStdioMcpBridge(options: BrudMcpServerOptions): Promise<{
  readonly stdio: StdioServerHandle;
  readonly panel: SharedPanelHandle;
  readonly executor: KernelExecutor;
}> {
  const logger = options.logger ?? new McpLogger();
  const home = options.home ?? options.config.home ?? resolve(process.cwd(), '.brud');
  const panel = options.panel ?? await acquireSharedPanel({ home, logger });
  const executor = options.executor ?? await createDaemonExecutor({
    home,
    clientName: options.defaultClientName ?? options.config.name,
    ...(options.config.configPath ? { configPath: options.config.configPath } : {}),
  });

  const stdio = serveStdio(() => createBrudMcpServer({
    config: options.config,
    executor,
    panel,
    logger,
    defaultClientName: options.defaultClientName,
    actAsUser: options.actAsUser,
  }));

  return { stdio, panel, executor };
}

/**
 * Embedded helper for single-process Node apps without `@brud/daemon`.
 */
export async function serveMcp(
  kernel: EmbeddedKernel,
  options: {
    readonly config: BrudMcpConfig;
    readonly capabilities?: readonly string[];
    readonly actAsUser?: string;
    readonly panel?: SharedPanelHandle;
    readonly logger?: McpLogger;
    readonly defaultClientName?: string;
  },
): Promise<StdioServerHandle> {
  const logger = options.logger ?? new McpLogger();
  const executor = createEmbeddedKernelExecutor(kernel, options.capabilities ?? []);
  return serveStdio(() => createBrudMcpServer({
    config: options.config,
    executor,
    panel: options.panel,
    logger,
    defaultClientName: options.defaultClientName,
    actAsUser: options.actAsUser,
  }));
}
