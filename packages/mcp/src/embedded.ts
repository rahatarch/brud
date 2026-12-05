import type { KernelKindInfo } from '@brud/protocol';
import {
  PRIVATE_REFUSAL_MESSAGE,
  interpretRouteResult,
  type KernelExecutor,
  type RouteCallOutcome,
} from './daemonBridge.js';

/**
 * Structural view of an in-process Brud kernel.
 *
 * The MCP package defines this itself so that `server.ts` and `httpServer.ts`
 * never import types from `@brud/kernel`. A real `BrudKernel` satisfies this
 * shape. The kernel package is loaded lazily only when an embedded executor is
 * actually used.
 */
export interface EmbeddedKernel {
  /** Runs `operation` inside a host-origin call chain with the given capabilities. */
  runHostCall<T>(session: EmbeddedHostSession, operation: () => T): T;

  /** Resolves a kernel service for the given caller and token. */
  requestAccess(caller: EmbeddedServiceContext, token: unknown): unknown;

  /** Reads the kernel's observation stream when the kernel exposes it. */
  readObservations?(): readonly unknown[];
}

/** Host session declaration accepted by an embedded kernel. */
export interface EmbeddedHostSession {
  readonly capabilities?: Iterable<string>;
}

/** Caller context accepted by an embedded kernel's access broker. */
export interface EmbeddedServiceContext {
  readonly callerId: string;
  readonly tier: string;
  readonly options: Readonly<Record<string, unknown>>;
}

/** The resolution primitive returned by `requestAccess`. */
export interface EmbeddedApiRegistry {
  resolve<T = unknown>(name: string, options?: unknown): T | null;
}

/** Minimal routing surface resolved from the exposed API registry. */
export interface SyntaxRouteHandle {
  kinds(): unknown;
  route(text: string, options?: { readonly maxOperations?: number }): Promise<unknown> | unknown;
}

type KernelModule = typeof import('@brud/kernel');

let kernelModulePromise: Promise<KernelModule> | undefined;

/**
 * Loads `@brud/kernel` on first use and caches the module for later calls.
 *
 * The import stays dynamic so importing `@brud/mcp` never touches the kernel
 * package. The daemon-backed stdio bridge and the HTTP relay therefore work
 * without `@brud/kernel` installed.
 */
function loadKernelModule(): Promise<KernelModule> {
  kernelModulePromise ??= import('@brud/kernel');
  return kernelModulePromise;
}

/**
 * Wraps an in-process `EmbeddedKernel` directly (used by `serveMcp` and `serveMcpHttp`).
 */
export function createEmbeddedKernelExecutor(
  kernel: EmbeddedKernel,
  capabilities: readonly string[] = [],
): KernelExecutor {
  async function withSyntax<T>(fn: (syntax: SyntaxRouteHandle) => Promise<T> | T): Promise<T> {
    const { ExposedApiRegistryToken } = await loadKernelModule();
    return kernel.runHostCall({ capabilities: [...capabilities] }, async () => {
      const registry = kernel.requestAccess(
        { callerId: 'brud.mcp', tier: 'userland', options: {} },
        ExposedApiRegistryToken,
      ) as EmbeddedApiRegistry;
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
      const obsBefore = typeof kernel.readObservations === 'function' ? kernel.readObservations().length : 0;
      try {
        const routed = await withSyntax((syntax) => syntax.route(text, { maxOperations: 1 }));
        const outcome = interpretRouteResult(routed as Record<string, unknown>);
        if (!outcome.ok && typeof kernel.readObservations === 'function') {
          const newObs = kernel.readObservations().slice(obsBefore);
          const detailObs = newObs
            .map((entry) => {
              const e = entry as unknown as { readonly detail?: unknown; readonly reason?: unknown; readonly code?: unknown; readonly event?: unknown };
              return e.detail ?? e.reason ?? e.code ?? e.event;
            })
            .filter((v): v is string => typeof v === 'string' && v.length > 0);
          if (detailObs.length > 0 && outcome.internalReason && !outcome.internalReason.includes(detailObs[0]!)) {
            return {
              ...outcome,
              internalReason: `${outcome.internalReason} (${detailObs.join('; ')})`,
            };
          }
        }
        return outcome;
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
