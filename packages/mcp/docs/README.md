---
package: "@brud/mcp"
version: "0.1.0"
status: beta
source: src/index.ts
---

# `@brud/mcp`

`@brud/mcp` is the official Model Context Protocol (MCP) bridge for BrudOS. It exposes your application's BrudOS operations as standard MCP tools while enforcing owner-configured risk rules, native client-side confirmations, and strict AI tier isolation.

The central copy of these docs lives in [`docs-next/10-mcp/`](../../docs-next/10-mcp/README.md).

## Who It Is For

- **BrudOS Builders** connecting local BrudOS apps or daemons to MCP-compatible AI clients (Claude Desktop, Claude Code, Cursor, Windsurf).
- **AI Agents** discovering and invoking exposed BrudOS tools safely under owner-defined `allow`, `ask`, and `block` policies.

## Supported Transports

1. **Stdio Daemon Bridge (`brud-mcp` / `startStdioMcpBridge`):** Connects to `@brud/daemon` strictly as tier `'ai'` and serves MCP over stdio.
2. **Embedded In-Process Stdio (`serveMcp`):** Wraps an in-process `BrudKernel` directly over stdio without starting a separate daemon.
3. **Streamable HTTP (`serveMcpHttp`):** Serves MCP over `http://127.0.0.1:<port>/mcp` with bearer token authentication and `Host`/`Origin` validation.
4. **Stdio-to-HTTP Relay (`startStdioHttpRelay`):** Bridges stdio MCP clients (such as Claude Desktop) to a running `serveMcpHttp` instance.

## What It Cannot Do Yet

- **Tools only:** MCP resources and prompts are not exposed in v1.
- **One operation per call:** Every tool call routes a single BrudOS operation (`maxOperations: 1`).
- **Localhost only:** Streamable HTTP and the live activity panel bind strictly to `127.0.0.1`; remote cloud MCP and OAuth are not supported in v1.
