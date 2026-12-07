---
group: cli
component: cli
type: Added
bump: minor
issue: 165
pr: 0
breaking: false
---

Added the mirrored participant code emitter and runtime shims for `brud wrap`, generating native-extension adapters for direct and web functions.

### Changelog

Added `packages/cli/src/commands/wrap/emitter.ts`. It emits one participant source file per unit in the unit's native extension (`.ts`, `.js`, `.mjs`, `.cjs`), imports the host unit through a relative path, and declares the participant with `defineParticipant` and a version 2 policy. Operations dispatch by profile: direct operations invoke the host export, web operations run through a `callController` in-memory request/reply shim handling `status`, `json` and `send`, and lifecycle operations call an `ensureInit` guard first. `composeManifest` builds the composition configuration that registers every generated participant.
