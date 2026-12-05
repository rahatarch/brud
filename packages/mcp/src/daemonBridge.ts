import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  connectToDaemon,
  DaemonNotRunningError,
  DaemonStartupTimeoutError,
  type DaemonClient,
} from '@brud/daemon';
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

export class DaemonConnectionSetupError extends Error {
  readonly code = 'MCP_DAEMON_SETUP_ERROR';

  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'DaemonConnectionSetupError';
  }
}

export const PRIVATE_REFUSAL_MESSAGE = "not allowed by this app's rules";

/**
 * Ensures `@brud/mcp` connects to `@brud/daemon` strictly as the `'ai'` tier.
 */
export function assertAiTier(tier: string): 'ai' {
  if (tier !== 'ai') {
    throw new DaemonConnectionSetupError(`@brud/mcp must connect with the "ai" tier only (refused tier "${tier}")`);
  }
  return 'ai';
}

/**
 * Interprets `@brud/kernel@0.1.0` `Router.route()` results:
 * - Top-level: `{ status: 'success' | 'failed' | ..., operations: RouteOutcome[], dispatched, failed, parseError? }`
 * - Outcome: `{ status: 'dispatched' | 'refused' | 'operation_not_declared' | 'unknown_kind' | ..., error?, result?: { status: 'success' | 'failed' | 'aborted' | 'skipped', data?, error? } }`
 */
export function interpretRouteResult(routed: Record<string, unknown>): RouteCallOutcome {
  if (routed.parseError && typeof routed.parseError === 'object') {
    const pe = routed.parseError as { code?: unknown; friendly?: unknown };
    return {
      ok: false,
      privateError: PRIVATE_REFUSAL_MESSAGE,
      internalReason: String(pe.friendly ?? pe.code ?? 'parse error'),
    };
  }

  const ops = Array.isArray(routed.operations) ? routed.operations : [];
  const first = ops[0] as {
    readonly status?: string;
    readonly error?: unknown;
    readonly result?: { readonly status?: string; readonly data?: unknown; readonly error?: unknown };
  } | undefined;

  const failedCount = typeof routed.failed === 'number' ? routed.failed : 0;
  const topOk = (routed.status === 'success' || routed.ok === true) && failedCount === 0;

  if (!first) {
    return topOk
      ? { ok: true, value: routed }
      : { ok: false, privateError: PRIVATE_REFUSAL_MESSAGE, internalReason: String(routed.error ?? routed.status ?? 'route failed') };
  }

  const outcomeStatus = first.status;
  const participantResult = first.result;

  if (
    topOk
    && (outcomeStatus === 'dispatched' || outcomeStatus === 'routed' || outcomeStatus === 'success' || outcomeStatus === undefined)
    && (!participantResult || participantResult.status === 'success')
  ) {
    const value = participantResult
      ? (participantResult.data !== undefined ? participantResult.data : participantResult)
      : routed;
    return { ok: true, value };
  }

  const internalReason = participantResult?.error !== undefined
    ? (typeof participantResult.error === 'string' ? participantResult.error : JSON.stringify(participantResult.error))
    : typeof first.error === 'string'
      ? first.error
      : typeof outcomeStatus === 'string'
        ? outcomeStatus
        : typeof participantResult?.status === 'string'
          ? participantResult.status
          : 'operation refused or failed';

  return {
    ok: false,
    privateError: PRIVATE_REFUSAL_MESSAGE,
    internalReason,
  };
}

/**
 * Connects to `@brud/daemon` strictly as tier `'ai'` with per-client `clientInfo`.
 *
 * An already-running daemon is always reused. When none is running and
 * `spawnIfMissing` is enabled, the bridge resolves a composition and starts
 * the daemon on demand. A cold home that contains only `brud.config.json` is
 * therefore enough for the MCP bridge; no separate daemon terminal is required.
 */
export async function createDaemonExecutor(options: {
  readonly home: string;
  readonly clientName: string;
  readonly clientVersion?: string;
  readonly configPath?: string;
  readonly spawnIfMissing?: boolean;
  readonly tier?: string;
}): Promise<KernelExecutor> {
  const tier = assertAiTier(options.tier ?? 'ai');
  const bootOptions = readBootOptionsFromEnv();
  const spawnIfMissing = options.spawnIfMissing ?? true;
  const clientInfo = {
    name: options.clientName,
    version: options.clientVersion ?? '1.0.0',
  } as const;

  try {
    const live = await connectToDaemon({
      home: options.home,
      tier,
      spawnIfMissing: false,
      clientInfo,
    });
    return buildDaemonExecutor(live, options.configPath, bootOptions);
  } catch (error: unknown) {
    if (!spawnIfMissing) {
      throw error;
    }

    if (!(error instanceof DaemonNotRunningError)) {
      throw error;
    }
  }

  const compositionCandidates = [
    ...(options.configPath === undefined ? [] : [resolve(options.configPath)]),
    join(process.cwd(), 'brud.config.json'),
    join(resolve(options.home), 'brud.config.json'),
  ];
  const operatorConfigPath = join(options.home, 'daemon.json');
  const composition = compositionCandidates.find((candidate) => existsSync(candidate));
  const hasOperatorConfig = existsSync(operatorConfigPath);

  if (composition === undefined && !hasOperatorConfig) {
    const searched = [...compositionCandidates, operatorConfigPath].join(', ');
    throw new DaemonConnectionSetupError(
      `Cannot auto-spawn brud-daemon for home "${options.home}": no composition found. Searched: ${searched}. Create brud.config.json or daemon.json, or use serveMcpHttp(kernel) for embedded apps.`,
    );
  }

  let client: DaemonClient;
  try {
    client = await connectToDaemon({
      home: options.home,
      tier,
      spawnIfMissing: true,
      clientInfo,
      ...(composition === undefined ? {} : { composition }),
    });
  } catch (error: unknown) {
    if (error instanceof DaemonStartupTimeoutError && error.cause instanceof Error) {
      throw new DaemonConnectionSetupError(
        `brud-daemon failed to start in "${options.home}": ${error.cause.message}`,
        { cause: error },
      );
    }
    throw error;
  }

  return buildDaemonExecutor(client, options.configPath, bootOptions);
}

/** Reads `BRUD_MCP_BOOT_VALUES` JSON file if set, or returns `{}`. */
export function readBootOptionsFromEnv(): Record<string, unknown> {
  const bootValuesPath = process.env.BRUD_MCP_BOOT_VALUES;
  if (!bootValuesPath) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(bootValuesPath, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      process.stderr.write(`[brud-mcp] BRUD_MCP_BOOT_VALUES must be a JSON object: ${bootValuesPath}\n`);
      process.exit(1);
    }
    return parsed as Record<string, unknown>;
  } catch {
    process.stderr.write(`[brud-mcp] Failed to read or parse BRUD_MCP_BOOT_VALUES file: ${bootValuesPath}\n`);
    process.exit(1);
  }
}

async function buildDaemonExecutor(
  client: DaemonClient,
  configPath?: string,
  bootOptions: Record<string, unknown> = readBootOptionsFromEnv(),
): Promise<KernelExecutor> {
  const boot = await client.request('kernel.boot', {
    ...(configPath ? { configPath } : {}),
    options: bootOptions,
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
 * Wraps an in-process `BrudKernel` directly (used by `serveMcp` and `serveMcpHttp`).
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
