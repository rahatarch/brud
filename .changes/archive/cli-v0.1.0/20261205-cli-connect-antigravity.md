---
group: cli
component: cli
type: Added
bump: minor
issue: 102
pr: 0
breaking: false
---

Added the `antigravity` client preset to `brud connect`, supporting workspace `.agents/mcp_config.json` and global (`--global`) `~/.gemini/config/mcp_config.json` across Linux, macOS, and Windows.

### Changelog

Added `'antigravity'` to `SupportedClient` and `--global` to `CONNECT_FLAGS` in `packages/cli/src/commands/connect/index.ts`, updating `resolveClientConfigPath()` and `runConnect()` to target `.agents/mcp_config.json` (workspace) or `.gemini/config/mcp_config.json` (global) with timestamped `.bak` backups.
