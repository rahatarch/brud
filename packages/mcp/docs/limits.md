---
package: "@brud/mcp"
version: "0.1.0"
status: beta
source: src/index.ts
---

# Limits & Non-Goals

- **Single operation per tool call (`maxOperations: 1`):** `@brud/mcp` routes exactly one `[BRUD]` operation per `tools/call`. Multi-step workflows require multiple tool calls.
- **Localhost execution only:** `serveMcpHttp` and `panelServer` bind strictly to `127.0.0.1` with local `0o600` bearer token files. Remote cloud MCP hosting and OAuth are planned for a future release and are not supported in v1.
- **Tools only:** Only MCP `tools/list` and `tools/call` are implemented. MCP resources and prompts are not exposed in v1.
- **Audit log buffer:** `McpLogger` retains the most recent `500` `McpAuditLogEntry` records in memory (while streaming all lines to `stderr`).
- **Static `actAsUser` binding:** Embedded hosts using `actAsUser` bind all MCP calls to that single user ID and reject AI-supplied `userId` arguments.
- **Open kinds fallback:** Kinds without declared `operations` expose a single `<kind>_call` tool accepting `{ operation, params }` without per-operation JSON Schema validation.
