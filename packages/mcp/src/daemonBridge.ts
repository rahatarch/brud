import { connectToDaemon, type DaemonClient } from '@brud/daemon';
import { ExposedApiRegistryToken, type BrudKernel } from '@brud/kernel';
import type { KernelBootResult, KernelKindInfo, KernelKindsResult } from '@brud/protocol';

interface SyntaxRouteHandle {
  kinds(): unknown;
  route(text: string, options?: { readonly maxOperations?: number }): Promise<unknown> | unknown;
}

export interface RouteCallOutcome {
  readonly ok: boolean;
  readonly value?: unknown;
  readonly privateError?: string;
  readonly internalReason?: string;
}

export interface KernelExecutor {
  listKinds(): Promise<readonly KernelKindInfo[]>;
  routeOne(text: string): Promise<RouteCallOutcome>;
  close(): Promise<void>;
}

const PRIVATE_REFUSAL_MESSAGE = "not allowed by this app's rules";

function interpretRouteResult(routed: Record<string, unknown>): RouteCallOutcome {
  const ops = Array.isArray(routed.operations) ? routed.operations : [];
  const first = ops[0] as Record<string, unknown> | undefined;
  const status = typeof first?.status === 'string' ? first.status : undefined;

  if (routed.ok === true && (!first || status === 'ok' || status === 'routed' || status === undefined)) {
    const value = first?.result ?? first?.data ?? routed;
    return { ok: true, value };
  }

  const reason = typeof first?.error === 'string'
    ? first.error
    : typeof first?.status === 'string'
      ? first.status
      : typeof routed.error === 'string'
        ? routed.error
        : 'operation refused or failed';

  return {
    ok: false,
    privateError: PRIVATE_REFUSAL_MESSAGE,
    internalReason: reason,
  };
}

/**
 * Connects to `@brud/daemon` strictly as tier `'ai'` with per-client `clientInfo`.
 */
export async function createDaemonExecutor(options: {
  readonly home: string;
  readonly clientName: string;
  readonly clientVersion?: string;
  readonly configPath?: string;
  readonly spawnIfMissing?: boolean;
}): Promise<KernelExecutor> {
  const client: DaemonClient = await connectToDaemon({
    home: options.home,
    tier: 'ai',
    spawnIfMissing: options.spawnIfMissing ?? true,
    clientInfo: {
      name: options.clientName,
      version: options.clientVersion ?? '1.0.0',
    },
  });

  const boot = await client.request('kernel.boot', {
    ...(options.configPath ? { configPath: options.configPath } : {}),
    options: {},
  }) as KernelBootResult;
  const instanceId = boot.instance.instanceId;

  return {
    async listKinds(): Promise<readonly KernelKindInfo[]> {
      const res = await client.request('kernel.kinds', { instanceId }) as KernelKindsResult;
      return res.kinds;
    },
    async routeOne(text: string): Promise<RouteCallOutcome> {
      try {
        const routed = await client.request('kernel.route', {
          instanceId,
          text,
          maxOperations: 1,
        });
        return interpretRouteResult(routed as Record<string, unknown>);
      } catch (error: unknown) {
        return {
          ok: false,
          privateError: PRIVATE_REFUSAL_MESSAGE,
          internalReason: error instanceof Error ? error.message : String(error),
        };
      }
    },
    async close(): Promise<void> {
      await client.close();
    },
  };
}

/**
 * Wraps an in-process `BrudKernel` directly (for M5 `serveMcp(kernel)`).
 */
export function createEmbeddedKernelExecutor(
  kernel: BrudKernel,
  capabilities: readonly string[] = [],
): KernelExecutor {
  async function withSyntax<T>(fn: (syntax: SyntaxRouteHandle) => Promise<T> | T): Promise<T> {
    return kernel.runHostCall({ capabilities: [...capabilities] }, async () => {
      const registry = kernel.requestAccess(
        { callerId: 'brud.mcp', tier: 'userland', options: {} },
        ExposedApiRegistryToken,
      );
      const syntax = registry.resolve<SyntaxRouteHandle>('syntax.route');
      if (syntax === null) {
        throw new Error('The kernel has no Router (syntax.route@1)');
      }
      return fn(syntax);
    });
  }

  return {
    async listKinds(): Promise<readonly KernelKindInfo[]> {
      return withSyntax((syntax) => syntax.kinds() as unknown as readonly KernelKindInfo[]);
    },
    async routeOne(text: string): Promise<RouteCallOutcome> {
      try {
        const routed = await withSyntax((syntax) => syntax.route(text, { maxOperations: 1 }));
        return interpretRouteResult(routed as unknown as Record<string, unknown>);
      } catch (error: unknown) {
        return {
          ok: false,
          privateError: PRIVATE_REFUSAL_MESSAGE,
          internalReason: error instanceof Error ? error.message : String(error),
        };
      }
    },
    async close(): Promise<void> {
      // Embedded executor does not own the caller's kernel lifecycle.
    },
  };
}
