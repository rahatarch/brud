---
group: cli
component: cli
type: Added
bump: minor
issue: 159
pr: 0
breaking: false
---

Added the foundation for the `brud wrap` interface exposure compiler: core type representations and topology collision guards that later phases build on.

### Changelog

Added the Normalized Interface Representation (NIR) contracts in `packages/cli/src/commands/wrap/types.ts` — `ParameterPresence`, `BindingParameter`, `OperationSignature`, `AdapterProfile`, `NormalizedInterfaceRepresentation`, and the `WrapDiagnostic` error codes (`WRAP_COLLISION_STEM`, `WRAP_COLLISION_CASE`, `WRAP_UNSUPPORTED_DYNAMIC_EXPORT`, `WRAP_INVALID_SYNTAX`, and others). Added `packages/cli/src/commands/wrap/topology.ts`, which mirrors a relative unit path to its adapter path under the same directory, preserves `.ts`, `.js`, `.mjs`, and `.cjs` format fidelity, refuses stem and case-folding collisions, and confines artifact paths to the output root.
