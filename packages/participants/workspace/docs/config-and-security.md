---
package: "@brud/workspace"
version: "0.1.0"
status: stable
source: src/index.ts
---

# Configuration & Security

## Path Normalization

`WorkspaceAuthority` normalizes the configured path on construction:

```ts
this.primaryRoot = workspacePath.trim().replace(/[\\/]+$/, '') || '/';
```

- Leading and trailing whitespace is trimmed.
- Trailing forward slashes (`/`) and backslashes (`\`) are stripped.
- If stripping trailing slashes yields an empty string (for example `'/'`), it falls back to `'/'`.
- If `workspacePath` is missing, empty, or whitespace-only, construction fails immediately (`workspacePath boot option is required`), preventing boot with an unbounded root.

## Pure In-Memory Authority (Zero Disk I/O)

`@brud/workspace` contains zero `node:*` imports and performs no filesystem I/O. It acts solely as the immutable root authority configured by the composition host at boot time.

## How Consuming Services Enforce Containment

Services that perform filesystem or validation operations (such as `@brud/filesystem` and `@brud/validation`) request `brud.workspace` (`scope: 'any'`), call `getWorkspacePath()` or `getRoots()`, and verify that every target path resolves strictly inside one of those roots—rejecting `..` traversal sequences and escaping symlinks before touching disk.
