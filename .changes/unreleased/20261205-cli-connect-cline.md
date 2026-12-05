---
group: cli
component: cli
type: Added
bump: minor
issue: 112
pr: 0
breaking: false
---

Added the `cline` client preset to `brud connect`, configuring Cline MCP servers in `.cline/mcp_settings.json` (workspace) or `~/.cline/data/settings/cline_mcp_settings.json` (`--global`).

### Changelog

Added `'cline'` to `SupportedClient` in `packages/cli/src/commands/connect/index.ts`, supporting `CLINE_MCP_SETTINGS_PATH`, VS Code `globalStorage` fallback, `streamableHttp` remote entries, `disabled: false`, `autoApprove: []`, and timestamped `.bak` backups.
