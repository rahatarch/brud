import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  Server,
  inputRequired,
  type ServerContext,
} from '@modelcontextprotocol/server';
import { serveStdio, type StdioServerHandle } from '@modelcontextprotocol/server/stdio';
import type { BrudKernel } from '@brud/kernel';
import type { BrudMcpConfig } from './config.js';
import {
  createDaemonExecutor,
  createEmbeddedKernelExecutor,
  type KernelExecutor,
} from './daemonBridge.js';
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

function hasElicitationUrlCapability(ctx: ServerContext, server: Server): boolean {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  const modernCaps = (envelope?.[CLIENT_CAPABILITIES_META_KEY] ?? envelope?.clientCapabilities) as
    | { elicitation?: { url?: unknown } }
    | undefined;
  if (modernCaps?.elicitation?.url !== undefined) {
    return true;
  }
  const caps = server.getClientCapabilities?.() as { elicitation?: { url?: unknown } } | undefined;
  return Boolean(caps?.elicitation?.url !== undefined);
}

/**
 * Creates one configured `@modelcontextprotocol/server` `Server` instance
 * wired to a BrudOS `KernelExecutor` and shared approval panel.
 */
export function createBrudMcpServer(options: {
  readonly config: BrudMcpConfig;
  readonly executor: KernelExecutor;
  readonly panel?: SharedPanelHandle;
  readonly logger: McpLogger;
  readonly defaultClientName?: string;
}): Server {
  const server = new Server(
    { name: options.config.name, version: '0.1.0' },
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

  async function refreshTools(): Promise<readonly MappedMcpTool[]> {
    const kinds = await options.executor.listKinds();
    cachedTools = mapKindsToMcpTools(kinds, options.config);
    return cachedTools;
  }

  server.setRequestHandler('tools/list', async () => {
    const tools = await refreshTools();
    return {
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: { type: 'object' as const, ...(tool.inputSchema as Record<string, unknown>) },
        ...(tool.outputSchema ? { outputSchema: { type: 'object' as const, ...(tool.outputSchema as Record<string, unknown>) } } : {}),
      })),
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
        content: [{ type: 'text', text: `Unknown tool: ${toolName}` }],
      };
    }

    if (tool.risk === 'block') {
      await logDecision(options, { client: clientName, tool: toolName, decision: 'block', detail: 'blocked by policy' });
      return {
        isError: true,
        content: [{ type: 'text', text: "not allowed by this app's rules" }],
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

    // Validate and serialize before asking for approval so poisoned inputs never enter the queue
    let brudText: string;
    try {
      brudText = serializeBrudCall(
        tool.kind,
        effectiveOp,
        effectiveArgs,
        tool.isOpenKind ? undefined : tool.inputSchema,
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
        content: [{ type: 'text', text: error instanceof Error ? error.message : 'Invalid tool arguments' }],
      };
    }

    if (tool.risk === 'ask') {
      const approvalResult = await handleAskApproval({
        ctx,
        server,
        options,
        clientName,
        tool,
        effectiveOp,
        effectiveArgs,
      });
      if (approvalResult.kind === 'input_required') {
        return approvalResult.result as never;
      }
      if (!approvalResult.approved) {
        return {
          isError: true,
          content: [{ type: 'text', text: approvalResult.message }],
        };
      }
    }

    const routed = await options.executor.routeOne(brudText);
    if (!routed.ok) {
      await logDecision(options, {
        client: clientName,
        tool: toolName,
        decision: 'refused',
        detail: routed.internalReason,
      });
      return {
        isError: true,
        content: [{ type: 'text', text: routed.privateError ?? "not allowed by this app's rules" }],
      };
    }

    await logDecision(options, {
      client: clientName,
      tool: toolName,
      decision: tool.risk === 'ask' ? 'approved' : 'allow',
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

async function handleAskApproval(params: {
  readonly ctx: ServerContext;
  readonly server: Server;
  readonly options: {
    readonly config: BrudMcpConfig;
    readonly panel?: SharedPanelHandle;
    readonly logger: McpLogger;
  };
  readonly clientName: string;
  readonly tool: MappedMcpTool;
  readonly effectiveOp: string;
  readonly effectiveArgs: Record<string, unknown>;
}): Promise<
  | { readonly kind: 'resolved'; readonly approved: true }
  | { readonly kind: 'resolved'; readonly approved: false; readonly message: string }
  | { readonly kind: 'input_required'; readonly result: unknown }
> {
  const { ctx, server, options, clientName, tool, effectiveOp, effectiveArgs } = params;

  if (!options.panel) {
    await logDecision(options, { client: clientName, tool: tool.name, decision: 'denied', detail: 'no approval panel available' });
    return { kind: 'resolved', approved: false, message: "not allowed by this app's rules" };
  }

  // Check for MRTR retry (`inputResponses` + `requestState` containing `approvalId`)
  const existingApprovalId = ctx.mcpReq.requestState<string>();
  if (ctx.mcpReq.inputResponses && typeof existingApprovalId === 'string' && existingApprovalId.length > 0) {
    const status = await options.panel.getApprovalStatus(existingApprovalId);
    if (status === 'approved') {
      return { kind: 'resolved', approved: true };
    }
    await logDecision(options, {
      client: clientName,
      tool: tool.name,
      decision: status === 'expired' ? 'expired' : 'denied',
    });
    return { kind: 'resolved', approved: false, message: status === 'expired' ? 'Approval expired' : 'Action denied by user' };
  }

  const created = await options.panel.createApproval({
    client: clientName,
    tool: tool.name,
    kind: tool.kind,
    operation: effectiveOp,
    args: effectiveArgs,
    timeoutMs: options.config.approvalTimeoutMs,
  });

  await logDecision(options, { client: clientName, tool: tool.name, decision: 'ask', detail: `approvalId=${created.approvalId}` });

  // 2026-07-28 MRTR or legacy client with `elicitation` capability (SDK legacyShim translates elicitUrl)
  if (hasElicitationUrlCapability(ctx, server)) {
    return {
      kind: 'input_required',
      result: inputRequired({
        inputRequests: {
          approval: inputRequired.elicitUrl({
            message: `${clientName} wants to run ${tool.name}. Open the approval panel to approve or deny.`,
            url: created.approvalUrl,
          }),
        },
        requestState: created.approvalId,
      }),
    };
  }

  // Legacy client without `elicitation`: only hold if client sent a progressToken
  const progressToken = ctx.mcpReq._meta?.progressToken;
  if (progressToken === undefined) {
    await options.panel.decideApproval(created.approvalId, 'denied', 'legacy client lacks elicitation and progressToken');
    await logDecision(options, {
      client: clientName,
      tool: tool.name,
      decision: 'denied',
      detail: 'no elicitation or progressToken',
    });
    return { kind: 'resolved', approved: false, message: 'Approval required (client does not support interactive approval)' };
  }

  const heartbeat = setInterval(() => {
    void ctx.mcpReq.notify({
      method: 'notifications/progress',
      params: { progressToken, progress: 0, message: `Waiting for approval in control panel (${created.approvalId})` },
    }).catch(() => {});
  }, 5_000);
  heartbeat.unref?.();

  try {
    const finalStatus = await options.panel.waitForApproval(created.approvalId);
    if (finalStatus === 'approved') {
      return { kind: 'resolved', approved: true };
    }
    await logDecision(options, {
      client: clientName,
      tool: tool.name,
      decision: finalStatus === 'expired' ? 'expired' : 'denied',
    });
    return { kind: 'resolved', approved: false, message: finalStatus === 'expired' ? 'Approval expired' : 'Action denied by user' };
  } finally {
    clearInterval(heartbeat);
  }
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
  const home = options.home ?? options.config.home ?? `${process.cwd()}/.brud`;
  const panel = options.panel ?? await acquireSharedPanel({ home, logger });
  const executor = options.executor ?? await createDaemonExecutor({
    home,
    clientName: options.defaultClientName ?? options.config.name,
    ...(options.config.configPath ? { configPath: options.config.configPath } : {}),
  });

  const stdio = serveStdio(() => {
    const server = createBrudMcpServer({
      config: options.config,
      executor,
      panel,
      logger,
      defaultClientName: options.defaultClientName,
    });
    // Wrap CallToolRequestSchema to unwrap InputRequiredEarlyReturn cleanly
    return server;
  });

  return { stdio, panel, executor };
}

/**
 * M5: Embedded helper for single-process Node apps without `@brud/daemon`.
 */
export async function serveMcp(
  kernel: BrudKernel,
  options: {
    readonly config: BrudMcpConfig;
    readonly capabilities?: readonly string[];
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
  }));
}
