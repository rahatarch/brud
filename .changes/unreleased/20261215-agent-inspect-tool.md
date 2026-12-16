---
group: agent
component: agent
type: Added
bump: minor
issue: 194
pr: 195
breaking: false
---

Added `brud_inspect` to `@brud/agent`: it runs `brud inspect --json` for a project and returns its participants, kinds, package exposures, and capability probe results.

### Changelog

Added `packages/agent/src/inspect.ts` with `runBrudInspect`. It resolves a project directory to `<dir>/brud.config.json` (or uses a composition file path as-is), spawns `brud inspect <config> --json` with one `--cap` per requested capability, and normalizes the CLI JSON into `{ participants, kinds, packages }`. `participants` are `{ id, tier, initialized }`, `kinds` are `{ kind, description?, operations? }`, and packages carry their exposures with `resolves.none`, `resolves.policy`, and `resolves.given` probes. A missing composition returns `NO_COMPOSITION` without invoking the CLI; a failed inspect returns `INSPECT_FAILED` with the first failing finding's cause and the raw findings; malformed output returns `INSPECT_OUTPUT_INVALID`. Registered `brud_inspect` on the MCP server, added tests, and documented the tool and its read-only behavior. Also fixed `brud_init` with `install: true`: it now finds the CLI's JSON result after the `npm install` output instead of failing with `INIT_OUTPUT_INVALID`, and added a regression test.
