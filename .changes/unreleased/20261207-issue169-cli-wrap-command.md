---
group: cli
component: cli
type: Added
bump: minor
issue: 169
pr: 0
breaking: false
---

Added the `brud wrap` command for sub-second deterministic capability synthesis from existing codebases without code rewrites.

### Changelog

Added `brud wrap <target-path>` in `packages/cli`, connecting source discovery, the AST scanner, the profile classifier, the emitter, the incremental cache, and MCP generation into one pipeline. Options are `--out`, `--config`, `--mcp`, `--force`, and `--dry-run`. The command reads the host tree without editing it, writes mirrored participants under the output directory by staging a generation and swapping it into place, reconciles the composition, and prunes deleted units. With `--mcp` it writes `brud.mcp.json` with read-like operations `allow`, mutations and web controllers `ask`, and delete/remove operations `block`. The `wrap` documentation graduated to stable across README, usage, reference, limits, and for-agents, with end-to-end tests that boot the generated composition and route an operation through the kernel.
