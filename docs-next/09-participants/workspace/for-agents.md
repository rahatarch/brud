---
package: "@brud/workspace"
version: "0.1.0"
status: stable
source: src/index.ts
---

# `@brud/workspace` Guide for AI Agents

## Checklist to Connect `@brud/workspace`

1. **Install:** Run `npm install @brud/workspace`.
2. **Configure boot path:** Provide `workspace.path` (or `workspace.root`) in `brud.config.json` service options or `kernel.boot({ options: { 'workspace.path': ... } })`.
3. **Never hardcode `process.cwd()` inside participants:** Resolve `'brud.workspace'` from `ExposedApiRegistry` so all services share the host-configured root.
4. **Use the exact method names:** Call `getWorkspacePath()` or `getRoots()` (do not invent `getRoot()` or `resolvePath()`).

## Copyable TypeScript Snippet

```ts
import { defineParticipant } from '@brud/sdk/participant';
import type { WorkspaceExposure } from '@brud/workspace';

export const createReaderService = defineParticipant({
  id: 'app.reader',
  description: 'Reads workspace root from @brud/workspace',
  tier: 'userland',
  requests: ['brud.workspace'],

  create: () => ({}),

  onRunning: (ctx) => {
    const workspace = ctx.registry.resolve<WorkspaceExposure>('brud.workspace');
    if (!workspace) {
      throw new Error('brud.workspace exposure refused or missing');
    }
    return {
      root: workspace.getWorkspacePath(),
      roots: workspace.getRoots(),
    };
  },
});
```

## Verification Command

```bash
npm test --workspace @brud/workspace
```

## Error Recovery

- **`workspacePath boot option is required`** -> Add `'workspace.path'` to `options` in `brud.config.json` or `kernel.boot({ options })`.
- **`registry.resolve('brud.workspace')` returns `null`** -> Verify `@brud/workspace` is registered in `brud.config.json` before services that depend on it.
