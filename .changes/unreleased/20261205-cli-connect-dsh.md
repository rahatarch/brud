---
group: cli
component: cli
type: Added
bump: minor
issue: 110
pr: 0
breaking: false
---

Added the `dsh` (and `deepseek` alias) client preset to `brud connect`, configuring DeepSeek Harness MCP client entries in `harness.yaml` (workspace) or `~/.dsh/config.yaml` (`--global`).

### Changelog

Added `'dsh'` and `'deepseek'` to `SupportedClient` in `packages/cli/src/commands/connect/index.ts` and zero-dependency YAML list helpers in `packages/cli/src/commands/connect/dshYaml.ts` to merge `@deepseek-ai/dsh-mcp-client` entries (`stdio` or `streamable-http`) while preserving existing items and timestamped `.bak` backups.
