---
package: "@brud/filesystem"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# Troubleshooting `@brud/filesystem`

## `brud.filesystem` resolves to `null`

- Ensure the caller requested `fs:read` (plus `fs:write` for mutations).
- Ensure `@brud/filesystem` is registered as an official participant in the composition.
- Resolve inside the same call chain that uses the handle.

## Boot fails with `not resolvable` or missing root

- Compose `@brud/workspace` before `@brud/filesystem` and pass `workspace.path`, or pass `filesystem.root` in boot options.
- Confirm the workspace root path exists or can be created by the process user.

## `FILE_TOO_LARGE`

- The payload exceeds `filesystem.maxFileBytes`. Compress or chunk the data, or raise the option deliberately.
- The limit counts UTF-8 bytes for strings and raw bytes for `Uint8Array`.

## `WorkspaceViolationError` with `PROTECTED_PATH_DENIED`

- The target is under `.git`, `.brud/history`, `.brud/settings.json`, or `.brudignore`. These paths are never mutable through `brud.filesystem`.

## `EXPOSED_API_UNAVAILABLE`

- A handle was stored past the end of its call chain. Resolve `brud.filesystem` again inside the current call.

## `COMMITTED_WITH_DURABILITY_WARNING`

- The file mutation committed on disk, but the directory `fsync` failed. Treat the file as updated and report the warning.
