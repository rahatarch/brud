---
group: core
component: sdk
type: Fixed
bump: patch
issue: 131
pr: 0
breaking: false
---

Kept the SDK participant layer lint-clean for release builds by giving the exposure projection a typed return value and making parameter-casting conditionals explicit.

### Changelog

Added an explicit `Record<string, unknown>` cast in `packages/sdk/src/participant/defineParticipant.ts` so the projection no longer returns `any`, and added curly braces to every `if` in `packages/sdk/src/participant/castParameters.ts`.
