---
package: "@brud/workspace"
version: "0.1.0"
status: stable
source: src/index.ts
---

# Limits & Boundaries

- **Path authority only:** `@brud/workspace` does not read, write, list, or watch files on disk.
- **Single primary root:** `getRoots()` currently returns a single-element array `[this.primaryRoot]`. Multi-root workspaces are not supported in `v0.1.0`.
- **No symlink or relative-path resolution:** `WorkspaceAuthority` only trims whitespace and strips trailing slashes. Resolving relative segments (`..`) and checking symlink targets is the responsibility of consuming filesystem and validation services.
- **Boot-time configuration:** The workspace root is fixed when the participant is constructed at boot and cannot be mutated while the kernel is running.
