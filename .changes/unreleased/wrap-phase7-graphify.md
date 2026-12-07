---
group: cli
component: cli
type: Added
bump: minor
issue: 171
pr: 0
breaking: false
---

Added `brud wrap --curate` to narrow a large generated surface to the operations that matter, and `brud wrap --add-tool` plus `brud search` for adding one operation later, so AI agents spend context on architecture rather than utilities.

### Changelog

Added `packages/cli/src/commands/wrap/graphifyBridge.ts`, which builds a code graph silently when a graph tool is available and reports nothing otherwise; any missing tool, installer, or malformed graph yields no hubs instead of an error. Added `curator.ts`, which keeps the operations on the graph's hub nodes and files, or falls back to a heuristic ranking favouring web controllers and services over utilities. Added `--curate` (writes `brud-curate.json` and prints agent next steps), `--allow-list` (writes an MCP config restricted to the selected operations), and `--add-tool` (appends one operation to an existing `brud.mcp.json`). Added the `brud search <query>` command that looks an operation up in the code graph. Documented the curation workflow in the MCP agent guide.
