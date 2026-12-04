---
package: "@brud/workspace"
version: "0.1.0"
status: stable
source: src/index.ts
---

# Troubleshooting `@brud/workspace`

## `workspacePath boot option is required`

- **Cause:** Neither `workspace.path` nor `workspace.root` was provided in `ctx.options` or `ctx.bootOptions` (or the provided value was `""` / whitespace-only).
- **Fix:** Set `workspace.path` in your composition `brud.config.json` options or pass `'workspace.path'` in `kernel.boot({ options: { 'workspace.path': process.cwd() } })`.

## `registry.resolve('brud.workspace')` Returns `null`

- **Cause:** `@brud/workspace` is not included in the composition's `services` list, or the policy for `brud.workspace` refused the caller.
- **Fix:** Ensure `@brud/workspace` is registered in `brud.config.json` and initialized before dependent services.
