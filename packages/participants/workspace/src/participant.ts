import { defineParticipant, type ParticipantContext } from '@brud/sdk/participant';

export interface WorkspaceExposure {
  getWorkspacePath(): string;
  getRoots(): readonly string[];
}

export class WorkspaceAuthority {
  private readonly primaryRoot: string;
  private readonly roots: readonly string[];

  constructor(workspacePath: string) {
    if (!workspacePath || workspacePath.trim().length === 0) {
      throw new Error('workspacePath boot option is required');
    }
    this.primaryRoot = workspacePath.trim().replace(/[\\/]+$/, '') || '/';
    this.roots = [this.primaryRoot];
  }

  getWorkspacePath(): string {
    return this.primaryRoot;
  }

  getRoots(): readonly string[] {
    return this.roots;
  }
}

export const createService = defineParticipant<WorkspaceAuthority>({
  id: 'brud.workspace',
  description: 'Workspace root authority for BrudOS',
  tier: 'userland',
  requests: [],

  exposes: {
    'brud.workspace': {
      version: 1,
      scope: 'any',
      policy: { policyVersion: 2 },
      handle: (_caller, ctx): WorkspaceExposure => ({
        getWorkspacePath: () => ctx.instance.getWorkspacePath(),
        getRoots: () => ctx.instance.getRoots(),
      }),
    },
  },

  create: (ctx: ParticipantContext<WorkspaceAuthority>): WorkspaceAuthority => {
    const raw =
      (ctx.options['workspace.path'] as string | undefined) ??
      (ctx.bootOptions['workspace.path'] as string | undefined) ??
      (ctx.options['workspace.root'] as string | undefined) ??
      (ctx.bootOptions['workspace.root'] as string | undefined);
    return new WorkspaceAuthority(raw ?? '');
  },
});
