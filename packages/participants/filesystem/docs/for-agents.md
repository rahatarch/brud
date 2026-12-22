---
package: "@brud/filesystem"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# `@brud/filesystem` Guide for AI Agents

## Checklist

1. **Install:** `npm install @brud/filesystem` and add `@brud/workspace` for the root.
2. **Configure:** pass `workspace.path` to `@brud/workspace` (or `filesystem.root` to `@brud/filesystem`).
3. **Declare capabilities:** callers request `fs:read` for reads and `fs:write` for mutations.
4. **Resolve inside the call:** `registry.resolve('brud.filesystem')`; never store handles across chains.
5. **Use workspace-relative paths:** never pass `..`, absolute paths outside the root, or protected paths.
6. **Use the exact method names:** see `reference.md`.
7. **Handle errors by code:** `FILE_TOO_LARGE`, `FILE_ALREADY_EXISTS`, `READ_ONLY_VIOLATION`, `WORKSPACE_PATH_VIOLATION` (`rule` field).

## Copyable TypeScript Snippet

```ts
import type { BrudFileSystem } from '@brud/filesystem';

export async function bootHandler(ctx: { resolve<T>(name: string): T | null }): Promise<void> {
  const fs = ctx.resolve<BrudFileSystem>('brud.filesystem');
  if (!fs) throw new Error('brud.filesystem refused or missing');

  await fs.writeAtomic('notes/today.md', '# Today\n');
  const text = await fs.readText('notes/today.md');
  console.log(text);
}
```

## Verification Command

```bash
npm test --workspace @brud/filesystem
```
