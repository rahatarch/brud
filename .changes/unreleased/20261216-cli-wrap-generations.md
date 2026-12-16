---
group: cli
component: cli
type: Changed
bump: minor
issue: 198
pr: 199
breaking: true
---

`brud wrap` now publishes generated participants under `brudos/generations/<id>/` and records the active generation in `brudos/current`, so a content edit no longer relocates sibling artifacts and every run publishes an atomic generation.

### Changelog

Changed the wrap publication model to content-addressed-by-path generation directories. A generation id now derives from the artifact path set only (`generationIdForPaths`), so a content-only edit keeps the same generation location. `compileAndPublish` owns staging, atomic rename, the `current` pointer, and retirement of older generations; the command no longer carries its own `publishMirror` and `previousGeneratedPaths` logic. `brud.config.json` references the active generation's artifacts, and emitted host imports are computed from the deeper generation path. `PublishResult` now reports a single `stats` object. The layout constants `GENERATION_DIRECTORY` and `STAGING_DIRECTORY` are the single source of truth. Removed the dead imports and `isDirectory` helper left by the partial refactor, restoring `typecheck:ci`. Updated the wrap tests/docs for generation paths, stats, active-generation lookup, and orphan pruning.

### Migration

Re-run `brud wrap` after upgrading. Generated participants now live under `brudos/generations/<id>/`, `brud.config.json` points there, and the active generation is recorded in `brudos/current`. If you script against the old flat `brudos/src` paths, resolve them from `brud.config.json` or `brudos/current`. A project wrapped by an older version keeps its flat `brudos/src` files; delete the old `brudos/` directory once before re-wrapping if you want a clean tree.
