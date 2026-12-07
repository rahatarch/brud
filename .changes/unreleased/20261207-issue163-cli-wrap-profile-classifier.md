---
group: cli
component: cli
type: Added
bump: minor
issue: 163
pr: 0
breaking: false
---

Added the operational profile classifier for `brud wrap`, distinguishing direct functions from web controllers and lifecycle operations.

### Changelog

Added `packages/cli/src/commands/wrap/profileClassifier.ts`. It assigns each operation exactly one profile and records the evidence: direct (`D`) by default, web context (`W`) for an Express `(req, res)` or `(req, res, next)` pair and a Fastify `(request, reply)` pair, and lifecycle guarded (`L`) only through explicit configuration or a declared setup hook. A single request-named argument never selects the web profile, and an ambiguous request/response shape is reported with `WRAP_AMBIGUOUS_WEB_CONTRACT` and classified direct. `applyProfiles` returns the unit with `profile`, `profileEvidence`, and `profileWitness` on every operation.
