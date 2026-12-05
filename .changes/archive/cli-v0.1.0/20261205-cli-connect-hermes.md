---
group: cli
component: cli
type: Added
bump: minor
issue: 106
pr: 0
breaking: false
---

Added the `hermes` client preset to `brud connect`, configuring Hermes Agent MCP servers in YAML under `mcp_servers:` for project (`config.yaml` / `.hermes/config.yaml`) and global (`--global`) setups.

### Changelog

Added `'hermes'` to `SupportedClient` in `packages/cli/src/commands/connect/index.ts` and zero-dependency YAML merge/read helpers in `packages/cli/src/commands/connect/hermesYaml.ts` to preserve existing YAML sections and `mcp_servers` entries with timestamped `.bak` backups.
