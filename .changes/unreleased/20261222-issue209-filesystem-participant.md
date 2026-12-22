---
group: filesystem
component: filesystem
type: Added
bump: minor
issue: 209
pr: 210
breaking: false
---

Published `@brud/filesystem` 0.1.0 as an independent BrudOS participant under `packages/participants/filesystem`. The package now builds and tests on its own, resolves the workspace root through `brud.workspace`, enforces its own containment and A10/`.brudignore` path policy, and adds write-size and path-length limits with a new `FILE_TOO_LARGE` error code.

### Changelog

Moved the package from `packages/services/BrudFileSystem` to `packages/participants/filesystem` and defined its entry with `defineParticipant`. Internalized the workspace containment engine and path validation policy so the package has no sibling service source imports. Added `filesystem.maxFileBytes` (default 64 MiB) and `filesystem.maxPathLength` (default 4096) options, `brud.workspace` giver binding, `brud.filesystem` and `brud.filesystem.journal` exposures, package docs, docs-next participant pages, release notes, and hardening tests. Updated services, plugins, daemon config, kernel test fixtures, build scripts, and `package-lock.json` for the new package location and `@brud/filesystem` name.
