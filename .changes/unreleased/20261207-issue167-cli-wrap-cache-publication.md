---
group: cli
component: cli
type: Added
bump: minor
issue: 167
pr: 0
breaking: false
---

Added the incremental content-addressed cache and generational publication engine for `brud wrap` for sub-second builds.

### Changelog

Added `packages/cli/src/commands/wrap/cache.ts`. Unit keys hash the normalized path, the content digest, and a compiler fingerprint that includes the parser version and emission options. A cached artifact is reused only after its stored bytes match the recorded digest, so corrupted bytes are recompiled; a forced run ignores cache reads. Publication stages a self-contained generation in an isolated directory, validates that every planned artifact exists and the composition manifest reconciles, then promotes it by replacing an active pointer in one atomic rename. A failed run leaves the previous generation untouched, and deleted source units are pruned from the new generation and its manifest.
