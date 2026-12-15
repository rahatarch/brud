# @brud/agent

The end-user-facing BrudOS agent. BrudOS is developer infrastructure: a kernel, participants, kinds, and compositions. `@brud/agent` is the tool built on top of that infrastructure that makes BrudOS feel like magic to someone who never sees the kernel: install it, connect your AI client, and prompt.

Requires Node.js 22 or newer.

## Status

This package is a scaffold. The setup flow is not implemented yet: there is no setup command, MCP registration, daemon download, or skill-file installation, and no AI client is configured yet.

## Who It Is For

- End users and builders who want to use BrudOS through their AI client without working with the kernel directly.
- AI agents following the instructions in the package documentation.

## Documentation

The central copy of the documentation lives in [`docs-next/11-agent/`](../../docs-next/11-agent/README.md). The package copy is in [`docs/`](docs/README.md).
