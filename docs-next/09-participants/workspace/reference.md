---
package: "@brud/workspace"
version: "0.1.0"
status: stable
source: src/index.ts
---

# `@brud/workspace` API Reference

## Public Exports (`src/index.ts`)

| Export | Kind | Description |
|:--|:--|:--|
| `createService` | Participant | BrudOS participant definition (`id: 'brud.workspace'`, `tier: 'userland'`). |
| `WorkspaceAuthority` | Class | Holds and normalizes the primary workspace root and root list. |
| `WorkspaceExposure` | Type | Interface exposed on `brud.workspace` (`version: 1`, `scope: 'any'`). |

---

## `brud.workspace` Exposure (`version: 1`, `scope: 'any'`)

```ts
export interface WorkspaceExposure {
  getWorkspacePath(): string;
  getRoots(): readonly string[];
}
```

| Method | Parameters | Returns | Behavior |
|:--|:--|:--|:--|
| `getWorkspacePath()` | — | `string` | Returns the normalized primary workspace root path. |
| `getRoots()` | — | `readonly string[]` | Returns a read-only array containing the authorized workspace root(s). |

---

## `WorkspaceAuthority`

```ts
export class WorkspaceAuthority {
  constructor(workspacePath: string);
  getWorkspacePath(): string;
  getRoots(): readonly string[];
}
```

- `new WorkspaceAuthority(workspacePath)`: Trims whitespace, strips trailing `/` or `\` characters (falling back to `'/'` if empty after stripping), and initializes `[primaryRoot]`. Throws `Error('workspacePath boot option is required')` when `workspacePath` is empty or whitespace-only.

---

## Configuration Options

When booted via `createService`, `@brud/workspace` reads the first defined option in order:

1. `ctx.options['workspace.path']`
2. `ctx.bootOptions['workspace.path']`
3. `ctx.options['workspace.root']`
4. `ctx.bootOptions['workspace.root']`
