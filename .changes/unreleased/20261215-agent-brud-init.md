---
group: agent
component: agent
type: Added
bump: minor
issue: 188
pr: 189
breaking: false
---

Added `brud_init`, the first `@brud/agent` MCP tool. It scaffolds a BrudOS project by running `brud init` non-interactively with an explicit install decision, returns a structured result, handles an already-initialized project without error, and records the project in an agent-owned `.brudos/` state directory.

### Changelog

Added `packages/agent/src/brud-init.ts` with `runBrudInit` and a deterministic CLI runner: it spawns `brud` (or `BRUD_CLI_PATH`) with `--json`, `--no-install`/`--install`, and the project directory as cwd. Added `packages/agent/src/mcp.ts`, a minimal newline-delimited JSON-RPC stdio server exposing `tools/list` and `tools/call` for `brud_init`, and `packages/agent/src/cli.ts` as the `brud-agent` binary. On success the tool creates `.brudos/` with `manifest.json`, `state.json`, `logs/`, and `cache/`, and appends `.brudos/` to the project `.gitignore`. It never creates or touches `.brud/`. Added tests for the init paths, idempotency, state files, and MCP dispatch, plus documentation for the tool, server, errors, and limits.
