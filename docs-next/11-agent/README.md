---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/index.ts
---

# `@brud/agent`

`@brud/agent` is the end-user-facing BrudOS agent. It exposes BrudOS workflows to an AI client over MCP. The understand phase is `brud_init` (scaffold), `brud_analyze` (build and slice a code graph), `brud_graph_read` (read or skip a group), and `brud_judge_save` (persist exposure judgments).

The central copy of these docs lives in [`docs-next/11-agent/`](../../docs-next/11-agent/README.md).

## Status

Partial. The understand-phase tools and a stdio MCP server are implemented. The rest of the setup flow is not: there is no daemon download, client registration, or skill installation yet.

## What works

- `brud-agent` — a stdio MCP server that advertises `brud_init`, `brud_analyze`, `brud_graph_read`, and `brud_judge_save`.
- `brud_init` — scaffolds a project non-interactively (`brud init`), then creates the agent-owned `.brudos/` state directory.
- `brud_analyze` — runs Graphify, compresses the graph, and slices it into numbered groups under `.brudos/graph/`.
- `brud_graph_read` — serves one group and records it as read or skipped.
- `brud_judge_save` — saves the AI's exposure judgments after every group is read or skipped.

## What does not work yet

- It does not download a daemon.
- It does not register an MCP server in an AI client.
- It does not install skill files.

## Documentation

- [Install](install.md)
- [Usage](usage.md)
- [Reference](reference.md)
- [Configuration and security](config-and-security.md)
- [Troubleshooting](troubleshooting.md)
- [Limits](limits.md)
- [For agents](for-agents.md)
