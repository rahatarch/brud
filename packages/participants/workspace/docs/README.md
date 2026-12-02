# `@brud/workspace` Developer Documentation

`@brud/workspace` provides a single, shared source of truth for your application's active workspace folder (`brud.workspace`).

## Contents

- **[API Reference](API_REFERENCE.md)** — Methods and types for `brud.workspace`.
- **[AI Agent Guide](AI_AGENT_GUIDE.md)** — Rules for AI coding assistants integrating `@brud/workspace`.

## Configuration

| Option | Type | Required | Description |
|:--|:--|:--|:--|
| `workspace.path` | `string` | Yes (or `workspace.root`) | Path to the active project folder |
| `workspace.root` | `string` | Fallback | Alias for `workspace.path` |

## Example

```ts
import { defineParticipant } from '@brud/sdk/participant';
import type { WorkspaceExposure } from '@brud/workspace';

class ProjectTools {
  constructor(private readonly workspace: WorkspaceExposure) {}

  currentFolder() {
    return this.workspace.getWorkspacePath();
  }
}

export const createService = defineParticipant({
  id: 'acme.tools',
  description: 'Project tools',
  requests: [{ api: 'brud.workspace', version: 1 }],
  create: (ctx) => new ProjectTools(ctx.getApi<WorkspaceExposure>('brud.workspace')),
  exposes: {
    'acme.tools': {
      version: 1,
      scope: 'any',
      handle: (_caller, ctx) => ({
        currentFolder: () => ctx.instance.currentFolder(),
      }),
    },
  },
});
```
