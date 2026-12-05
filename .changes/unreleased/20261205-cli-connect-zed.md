---
group: cli
component: cli
type: Added
bump: minor
issue: 108
pr: 0
breaking: false
---

Added the `zed` client preset to `brud connect`, configuring Zed Editor MCP servers under `context_servers` in `.zed/settings.json` (workspace) or platform-specific `settings.json` (`--global`).

### Changelog

Added `'zed'` to `SupportedClient` in `packages/cli/src/commands/connect/index.ts`, resolving `.zed/settings.json` or global macOS/Linux/Windows Zed settings paths and merging under `context_servers` while preserving unrelated settings and timestamped `.bak` backups.
