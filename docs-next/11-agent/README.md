---
package: "@brud/agent"
version: "0.1.0"
status: planned
source: src/index.ts
---

# `@brud/agent`

`@brud/agent` is the end-user-facing BrudOS agent. Its job is to make BrudOS feel like magic to someone who never sees the kernel: install it, connect your AI client, and prompt.

The central copy of these docs lives in [`docs-next/11-agent/`](../../docs-next/11-agent/README.md).

## Status

Planned. This package is a scaffold; the setup flow is not implemented yet.

## Who It Is For

- **End users and builders** using BrudOS through their AI client.
- **AI agents** helping a user install and connect.

## What It Cannot Do Yet

- It does not have a setup command.
- It does not register an MCP server.
- It does not download a daemon.
- It does not install skill files or connect to an AI client.

## Documentation

- [Install](install.md)
- [Usage](usage.md)
- [Reference](reference.md)
- [Configuration and security](config-and-security.md)
- [Troubleshooting](troubleshooting.md)
- [Limits](limits.md)
- [For agents](for-agents.md)
