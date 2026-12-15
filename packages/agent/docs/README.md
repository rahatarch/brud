---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/index.ts
---

# `@brud/agent`

`@brud/agent` is the end-user-facing BrudOS agent. It exposes BrudOS workflows to an AI client over MCP. The first tool is `brud_init`, which scaffolds a project by wrapping the Brud CLI.

The central copy of these docs lives in [`docs-next/11-agent/`](../../docs-next/11-agent/README.md).

## Status

Partial. `brud_init` is implemented and served over a stdio MCP server. The rest of the setup flow is not: there is no daemon download, client registration, or skill installation yet.

## What works

- `brud-agent` — a stdio MCP server that advertises and runs `brud_init`.
- `brud_init` — scaffolds a project non-interactively (`brud init`), then creates the agent-owned `.brudos/` state directory.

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
