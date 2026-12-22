# Changelog

## [0.1.0] - 2026-12-22

### Added
- Production participant entry `createService` built with `defineParticipant` and the `brud.workspace` giver integration.
- Package documentation suite (`docs/`), README, changelog, and docs-next participant pages.
- Configurable limits `filesystem.maxFileBytes` (default 64 MiB) and `filesystem.maxPathLength` (default 4096).
- `FILE_TOO_LARGE` error code for oversized writes.
- Stress, resource-limit, and security regression tests (`production-hardening.test.ts`).

### Changed
- Moved the package from `packages/services/BrudFileSystem` to `packages/participants/filesystem` as an independently publishable participant.
- Internalized workspace containment and A10/`.brudignore` path policy; the package no longer imports sibling service source.
- `@brud/kernel` and `@brud/sdk` are peer dependencies.

### Fixed
- Fixed imports that referenced the removed `WorkspaceService` directory, restoring the full test suite.
- Deferred workspace binding now prepares the root (mkdir and stale staging sweep) on the participant's own runtime chain.
