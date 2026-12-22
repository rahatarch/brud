import type { IStorageDriver } from '../contracts/index.js';
import type { ServiceDescriptor, ExposedApiCaller } from '@brud/kernel';
import { defineParticipant, type CreateService } from '@brud/sdk/participant';
import {
  FILESYSTEM_EXPOSURE,
  FILESYSTEM_JOURNAL_EXPOSURE,
  FS_READ_CAPABILITY,
  FS_WRITE_CAPABILITY,
} from '../contracts/exposure.js';
import type { IBrudFileSystem } from '../contracts/IBrudFileSystem/IBrudFileSystem.js';
import { DurableNodeStorageDriver } from '../drivers/DurableNodeStorageDriver.js';
import type { IFileMutationJournal } from '../events/types.js';
import { BrudFileSystem } from '../orchestrator/BrudFileSystem.js';
import type { ValidationAuthority, WorkspaceAuthority } from '../orchestrator/BrudFileSystem.js';
import type {
  IWorkspaceService,
  WorkspacePathFlavor,
} from '../internal/workspace/contracts/IWorkspaceService.js';
import { WorkspaceService } from '../internal/workspace/orchestrator/WorkspaceService.js';
import { createStorageDriverPathPort } from '../internal/workspace/ports/StorageDriverPathPort.js';
import { ReadOnlyFacade } from '../projection/ReadOnlyFacade/ReadOnlyFacade.js';
import { FileSystemToken } from './tokens.js';

/** Namespace owned by the filesystem participant in the context contract. */
export const FILESYSTEM_CONTEXT_SCOPE = 'filesystem';

/** Namespaced context field holding an optional standalone workspace root. */
export const FILESYSTEM_ROOT_CONTEXT_FIELD = 'filesystem.root';

/** Exposure name of the workspace root giver this participant resolves. */
export const WORKSPACE_EXPOSURE = 'brud.workspace';

/** Minimal workspace exposure shape read at runtime. */
interface WorkspaceExposure {
  getWorkspacePath(): string;
  getRoots(): readonly string[];
}

/** Configuration for {@link createFileSystemDescriptor}. */
export interface FileSystemDescriptorOptions {
  /** Storage backend used by the service. Defaults to {@link DurableNodeStorageDriver}. */
  readonly driver?: IStorageDriver;

  /** Canonical workspace authority injected by a composition or test. */
  readonly workspace?: WorkspaceAuthority;

  /** @deprecated Ignored; path policy is owned by the participant. */
  readonly validation?: ValidationAuthority;

  /**
   * Reach the workspace and journal givers through exposures (`brud.workspace`)
   * at call time. Used by the participant module and service module.
   */
  readonly resolveGivers?: boolean;

  /** Canonical workspace root the service binds to when no authority is injected. */
  readonly root?: string;

  /** Path flavor used by the standalone fallback workspace authority. */
  readonly flavor?: WorkspacePathFlavor;

  /** Mutation journal the filesystem publishes pre/post descriptors to. */
  readonly mutationJournal?: IFileMutationJournal;

  /** Protected-prefix capabilities granted to specific core callers. */
  readonly authorizedWriteScopesByCaller?: Readonly<Record<string, readonly string[]>>;

  /** Maximum accepted payload size per write in bytes. */
  readonly maxFileBytes?: number;

  /** Maximum accepted relative path length in code units. */
  readonly maxPathLength?: number;
}

/**
 * Builds the caller-facing handle for the `brud.filesystem` exposure.
 *
 * The handle is derived from the kernel's caller view, never from arguments.
 */
export function createFileSystemHandle(
  authorizedScopesByCaller: Readonly<Record<string, readonly string[]>> = {},
): (caller: ExposedApiCaller, instance: BrudFileSystem) => IBrudFileSystem | null {
  return (caller, instance) => {
    if (caller.capabilities.has(FS_WRITE_CAPABILITY)) {
      const scopes = caller.identity === null ? [] : authorizedScopesByCaller[caller.identity] ?? [];

      return scopes.length > 0 ? instance.createAuthorizedProjection(scopes) : instance;
    }

    return caller.capabilities.has(FS_READ_CAPABILITY) ? new ReadOnlyFacade(instance) : null;
  };
}

/**
 * Builds the participant function for the filesystem.
 *
 * @param options - Driver, workspace authority, root, journal, and limit overrides.
 */
export function createFileSystemParticipant(
  options?: FileSystemDescriptorOptions,
): CreateService<BrudFileSystem> {
  const driver = options?.driver ?? new DurableNodeStorageDriver();
  const authorizedScopesByCaller = { ...options?.authorizedWriteScopesByCaller };
  const handle = createFileSystemHandle(authorizedScopesByCaller);
  const warmups: (() => void)[] = [];

  return defineParticipant<BrudFileSystem>({
    id: FileSystemToken.id,
    description: FileSystemToken.description,
    tier: 'core',
    requests: [],
    onRunning: async (ctx) => {
      for (const warm of warmups) {
        warm();
      }

      await ctx.instance.bindDeferredWorkspace();
    },
    exposes: {
      // The mutation feed: official participants subscribe; only the
      // filesystem publishes.
      [FILESYSTEM_JOURNAL_EXPOSURE]: {
        version: 1,
        scope: 'any',
        policy: { policyVersion: 2, official: true },
        handle: (_caller, ctx) => {
          const journal = ctx.instance.mutationJournal;

          return {
            subscribe: (listener: Parameters<IFileMutationJournal['subscribe']>[0]) =>
              journal.subscribe(listener),
          };
        },
      },
      [FILESYSTEM_EXPOSURE]: {
        version: 1,
        // Widened from runtime so history reaches this giver while serving
        // host-started calls; the capability policy still gates access.
        scope: 'any',
        policy: { policyVersion: 2, capabilities: [FS_READ_CAPABILITY] },
        handle: (caller, ctx) => handle(caller, ctx.instance),
      },
    },
    create: (ctx) => {
      warmups.length = 0;

      const resolveGivers = options?.resolveGivers === true;
      const giver = <T>(name: string): (() => T) => {
        let cached: T | null = null;
        const resolve = (): T => {
          cached ??= ctx.resolve<T>(name);

          if (cached === null) {
            throw new Error(`${FileSystemToken.id}: ${name} is not resolvable`);
          }

          return cached;
        };

        warmups.push(() => {
          cached ??= ctx.resolve<T>(name);
        });

        return resolve;
      };

      const option = (key: string): unknown =>
        options?.root !== undefined && key === FILESYSTEM_ROOT_CONTEXT_FIELD
          ? options.root
          : ctx.options[key] ?? ctx.bootOptions[key];

      let workspace = options?.workspace;

      if (workspace === undefined && resolveGivers) {
        const getWorkspace = giver<WorkspaceExposure>(WORKSPACE_EXPOSURE);

        workspace = (): IWorkspaceService => {
          const exposure = getWorkspace();
          const roots = [...exposure.getRoots()];
          const primaryRoot = exposure.getWorkspacePath();

          return new WorkspaceService({
            roots: roots.length > 0 ? roots : [primaryRoot],
            primaryRoot,
            port: createStorageDriverPathPort(driver),
            ...(options?.flavor === undefined ? {} : { flavor: options.flavor }),
          });
        };
      }

      const configuredRoot = option(FILESYSTEM_ROOT_CONTEXT_FIELD)
        ?? option('workspace.path')
        ?? option('workspace.root');
      const root = typeof configuredRoot === 'string' ? configuredRoot : '';

      if (workspace === undefined && root.length === 0) {
        throw new Error(
          `${FileSystemToken.id}: ${FILESYSTEM_ROOT_CONTEXT_FIELD} is required when ${WORKSPACE_EXPOSURE} is not resolved`,
        );
      }

      const maxFileBytes = numberOption(
        ctx.options['filesystem.maxFileBytes'] ?? ctx.bootOptions['filesystem.maxFileBytes'],
        options?.maxFileBytes,
      );
      const maxPathLength = numberOption(
        ctx.options['filesystem.maxPathLength'] ?? ctx.bootOptions['filesystem.maxPathLength'],
        options?.maxPathLength,
      );
      const serviceOptions = {
        root,
        ...(options?.mutationJournal === undefined
          ? {}
          : { mutationJournal: options.mutationJournal }),
        ...(options?.flavor === undefined ? {} : { flavor: options.flavor }),
        ...(maxFileBytes === undefined ? {} : { maxFileBytes }),
        ...(maxPathLength === undefined ? {} : { maxPathLength }),
        ...(resolveGivers && options?.workspace === undefined ? { deferWorkspace: true } : {}),
      };

      return workspace !== undefined
        ? new BrudFileSystem(workspace, driver, serviceOptions)
        : new BrudFileSystem(root, driver, serviceOptions);
    },
  });
}

function numberOption(value: unknown, fallback: number | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }

  return fallback;
}

/**
 * Builds the filesystem participant descriptor.
 *
 * @param options - Driver, workspace authority, root, and journal overrides.
 * @returns A descriptor for `brud.core.filesystem`.
 */
export function createFileSystemDescriptor(
  options?: FileSystemDescriptorOptions,
): ServiceDescriptor<IBrudFileSystem, BrudFileSystem> {
  return createFileSystemParticipant(options)() as unknown as ServiceDescriptor<
    IBrudFileSystem,
    BrudFileSystem
  >;
}

export const FileSystemDescriptor: ServiceDescriptor<IBrudFileSystem, BrudFileSystem> =
  createFileSystemDescriptor();
