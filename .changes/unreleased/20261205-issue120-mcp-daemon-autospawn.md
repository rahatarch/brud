---
group: mcp
component: mcp
type: Added
bump: minor
issue: 120
pr: 0
breaking: false
---

Made `brud-mcp` start the background daemon on demand when `brud.config.json` is available, so builders no longer need a separate daemon terminal.

### Changelog

`createDaemonExecutor` now reuses a running daemon first, then resolves a composition from the explicit config path, the project root, or the daemon home and spawns the daemon with that composition. When no composition is resolvable it throws `MCP_DAEMON_SETUP_ERROR` naming every searched path. The MCP bridge and the `brud mcp` default now agree with `brud connect` on the canonical local home `<cwd>/.brud`.
