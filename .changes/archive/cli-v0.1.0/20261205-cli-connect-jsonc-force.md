---
group: cli
component: cli
type: Fixed
bump: patch
issue: 114
pr: 0
breaking: false
---

Added JSONC comment/trailing-comma tolerance and a `--force` flag to `brud connect` so existing editor configs with comments can be updated and conflicting entries can be intentionally overwritten with a `.bak` backup.

### Changelog

Added zero-dependency `parseJsonc()` in `packages/cli/src/commands/connect/index.ts` to strip `//` comments, `/* ... */` blocks, and trailing commas outside string literals, and added `--force` to `CONNECT_FLAGS` to bypass `CONNECT_CONFLICT` while still writing timestamped `.bak` backups.
