---
group: agent
component: agent
type: Added
bump: minor
issue: 190
pr: 191
breaking: false
---

Added the understand-phase tools to `@brud/agent`: `brud_analyze` builds and slices a code graph into numbered groups, `brud_graph_read` serves a group and records it read or skipped, and `brud_judge_save` persists exposure judgments only after every group has been read or skipped.

### Changelog

Added `packages/agent/src/graphify.ts` to invoke Graphify (`extract <path> --code-only --no-viz --out <path>/.brudos/cache`), parse `graphify-out/graph.json`, and compress nodes to `{ label, file, degree }` and edges to `{ from, to, relation }`. Added `packages/agent/src/understand.ts` with `runBrudAnalyze` (fixed-size groups, manifest and status tracking under `.brudos/graph/`), `runBrudGraphRead` (read or skip, out-of-range reporting), and `runBrudJudgeSave` (gate on unread groups, SHA-256 content hashes, `.brudos/judgments.json`). Registered all three tools on the MCP server alongside `brud_init`. When `graphify` is not on PATH, `brud_analyze` provisions the `graphifyy` package through pipx or uv, then resolves the binary from known install directories if PATH still misses it, and reports the install command, version, and resolved path; if both fail it returns `GRAPHIFY_UNAVAILABLE` with the attempts and searched paths. The agent never writes `.brud/` and uses npm only. Added tests for slicing, group bounds, read/skip tracking, the gate message, judgment persistence, and missing files, plus documentation for the tools and state files.
