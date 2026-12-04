---
package: "@brud/workspace"
version: "0.1.0"
status: stable
source: src/index.ts
---

# Using `@brud/workspace`

## 1. Boot in a BrudOS Composition

Register `@brud/workspace` in `brud.config.json` (or pass `createService` when booting programmatically) and set `workspace.path` (or `workspace.root`):

```json
{
  "services": [
    {
      "package": "@brud/workspace",
      "official": true,
      "options": {
        "workspace.path": "/srv/my-project"
      }
    }
  ]
}
```

You can also supply `workspace.path` via boot options when starting the kernel or daemon:

```ts
await kernel.boot({
  options: {
    'workspace.path': process.cwd(),
  },
});
```

## 2. Resolve `brud.workspace@1` and Read Roots

Resolve `brud.workspace` from `ExposedApiRegistry` inside a participant or host call:

```ts
import type { WorkspaceExposure } from '@brud/workspace';

const workspace = ctx.registry.resolve<WorkspaceExposure>('brud.workspace');
if (!workspace) {
  throw new Error('brud.workspace is not available');
}

const primaryPath = workspace.getWorkspacePath();
const allowedRoots = workspace.getRoots();

console.log({ primaryPath, allowedRoots });
// { primaryPath: '/srv/my-project', allowedRoots: ['/srv/my-project'] }
```
