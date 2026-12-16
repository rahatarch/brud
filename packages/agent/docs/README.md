---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/index.ts
---

# `@brud/agent`

`@brud/agent` is the end-user-facing BrudOS agent. It exposes BrudOS workflows to an AI client over MCP. The understand phase is `brud_init` (scaffold), `brud_analyze` (build and slice a code graph), `brud_graph_read` (read or skip a group), and `brud_judge_save` (persist exposure judgments). The expose phase is `brud_wrap` (translate judgments and run `brud wrap --mcp`) and `brud_list_exposed` (report the written policy). `brud_inspect` reports the project's participants, kinds, and capability probes through `brud inspect`. The verify phase is `brud_check`, `brud_doctor`, `brud_call`, and `brud_verify` (one call combining check and doctor into a verdict), and the deliver phase is `brud_connect`.

The central copy of these docs lives in [`docs-next/11-agent/`](../../docs-next/11-agent/README.md).

## Status

Complete tool surface. The understand, expose, verify, and deliver CLI-wrapper tools (twelve tools) and the stdio MCP server are implemented. Not included: daemon download and skill installation.

## What works

- `brud-agent setup` — interactive (or `--client <name>`) setup that writes the selected AI client's MCP config with a `brud-agent` stdio entry, backing up an existing config and staying idempotent.
- `brud-agent` — a stdio MCP server that advertises `brud_init`, `brud_analyze`, `brud_graph_read`, `brud_judge_save`, `brud_wrap`, `brud_list_exposed`, `brud_inspect`, `brud_check`, `brud_doctor`, `brud_call`, `brud_connect`, and `brud_verify`.
- `brud_init` — scaffolds a project non-interactively (`brud init`), then creates the agent-owned `.brudos/` state directory.
- `brud_analyze` — runs Graphify, compresses the graph, and slices it into numbered groups under `.brudos/graph/`.
- `brud_graph_read` — serves one group and records it as read or skipped.
- `brud_judge_save` — saves the AI's exposure judgments after every group is read or skipped.
- `brud_wrap` — translates the `expose` judgments into an allow-list and runs `brud wrap --mcp`.
- `brud_list_exposed` — reports what `brud.mcp.json` and the composition actually expose.
- `brud_inspect` — returns the project's participants, kinds, and package exposures via `brud inspect`.
- `brud_check` — runs `brud check --json` and returns the composition findings.
- `brud_doctor` — runs `brud doctor --json` and returns machine, composition, and daemon findings.
- `brud_call` — routes one Brud document through `brud call --json` and returns the route result.
- `brud_connect` — runs `brud connect --json` to register the BrudOS MCP server in an AI client config.
- `brud_verify` — runs `brud check` and `brud doctor` and aggregates both checklists into one pass/fail verdict.

## What does not work yet

- It does not download a daemon.
- It does not install skill files.

## Documentation

- [Install](install.md)
- [Usage](usage.md)
- [Reference](reference.md)
- [Configuration and security](config-and-security.md)
- [Troubleshooting](troubleshooting.md)
- [Limits](limits.md)
- [For agents](for-agents.md)
