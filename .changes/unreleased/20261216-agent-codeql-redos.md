---
group: agent
component: agent
type: Fixed
bump: patch
issue: 196
pr: 197
breaking: false
---

Fixed a CodeQL `js/polynomial-redos` finding in `brud_init` by trimming leading and trailing hyphens with a linear scan instead of a backtracking regular expression, so a long hyphen run in the project path cannot stall the agent.

### Changelog

Replaced `/^-+|-+$/` in `packages/agent/src/brud-init.ts` `normalizeName` with a linear `trimHyphens` helper. Output is unchanged for ordinary names. Added a regression test that normalizes a 100,000-character hyphen run within a 2-second timeout.
