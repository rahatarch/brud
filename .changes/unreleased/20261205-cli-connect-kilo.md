---
group: cli
component: cli
type: Added
bump: minor
issue: 104
pr: 0
breaking: false
---

Added the `kilo` client preset to `brud connect`, supporting Kilo Code project (`kilo.json`, `kilo.jsonc`, or `.kilo/kilo.json`) and global (`--global`) configurations.

### Changelog

Added `'kilo'` to `SupportedClient` in `packages/cli/src/commands/connect/index.ts`, writing under `mcp.<serverName>` with `type: "local"` (flattened `command` array) or `type: "remote"` (`url`, `headers`), `enabled: true`, and timestamped `.bak` backups.
