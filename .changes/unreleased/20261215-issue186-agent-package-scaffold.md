---
group: agent
component: agent
type: Added
bump: minor
issue: 186
pr: 187
breaking: false
---

Added the `@brud/agent` package scaffold as the starting point for the end-user BrudOS agent, with workspace build, typecheck, and test wiring, a minimal package entry, and the required eight-page documentation skeleton marked as planned. The setup flow is not implemented yet.

### Changelog

Created `packages/agent` with manifest, TypeScript configuration, minimal `src/index.ts` entry and test, license, README, and the eight required documentation pages. Registered the package in root typecheck, build, test, and CI scripts, adopted its docs under `docs-next/11-agent` through the docs-sync map, and added the package to the workspace lockfile.
