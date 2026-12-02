# workspace 0.0.1

## Summary

Initial release of `@brud/workspace` — simple, single-source workspace path configuration for BrudOS apps.

## Changes

- Expose `brud.workspace` (`getWorkspacePath()`, `getRoots()`) from `workspace.path` / `workspace.root` startup options.
- Enforce non-empty `workspace.path` on kernel boot.
- Zero `node:*` imports, compatible with both official and unofficial participants.
- Add `README.md`, `CHANGELOG.md`, `LICENSE`, `docs/`, and real-kernel integration tests.
