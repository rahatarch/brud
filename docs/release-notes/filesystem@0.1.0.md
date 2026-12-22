# filesystem 0.1.0

## Summary
The first production release of `@brud/filesystem` as an independently publishable BrudOS participant. It moves the package into `packages/participants/filesystem`, removes sibling service dependencies, boots with `@brud/workspace`, and adds bounded resource limits and hardening tests.

## Changes
### Added
- Participant entry built with `defineParticipant`, exposing `brud.filesystem` with capability-shaped handles and `brud.filesystem.journal` for official callers.
- Options `filesystem.maxFileBytes` and `filesystem.maxPathLength`, with `FILE_TOO_LARGE` checked before staging.
- Eight-page documentation suite, package README, changelog, and docs-next participant pages.
- Stress, concurrency, resource-limit, and security regression tests.

### Changed
- Package location moved to `packages/participants/filesystem`; `@brud/kernel` and `@brud/sdk` are peer dependencies.
- Containment and A10/`.brudignore` policy are owned by the participant instead of sibling services.

### Fixed
- Imports that referenced the removed `WorkspaceService` directory now use the internal containment engine.
- Deferred workspace binding creates the root and sweeps stale staging files on the participant's runtime chain.
