---
package: "@brud/mcp"
version: "0.1.0"
status: beta
source: src/index.ts
---

# Troubleshooting

## `Cannot auto-spawn brud-daemon: missing daemon.json in "<home>"`

- **Cause:** `startStdioMcpBridge` (`brud-mcp`) tried to connect to `@brud/daemon`, but no live daemon was running and `<home>/daemon.json` does not exist.
- **Fix:** Create `daemon.json` in your `--home` directory (or start `brud-daemon` first), or use `serveMcp` / `serveMcpHttp` for embedded single-process apps.

## `ECONNREFUSED` or `<appName> is not running. Start it with BRUD_MCP=1, then restart Claude.`

- **Cause:** `startStdioHttpRelay` could not reach the `serveMcpHttp` TCP port or `<home>/mcp-http.token` is missing.
- **Fix:** Start your host app with `BRUD_MCP=1` (so `serveMcpHttp` listens on `127.0.0.1` and writes `mcp-http.token`), then restart the MCP client.

## `MCP HTTP port <port> in "<home>" is already in use` (`EADDRINUSE`)

- **Cause:** Another process is bound to the configured `port` or the persisted port in `<home>/mcp-http.json`.
- **Fix:** Stop the conflicting process, pass a different `port`, or delete `<home>/mcp-http.json` so `serveMcpHttp` selects a fresh ephemeral port.

## Tool description starts with `[Requires user confirmation: ...]`

- **Cause:** The tool resolves to `risk: "ask"`. The server advertises it as destructive and expects the client to collect consent.
- **Fix:** Ask the user through the client's permission or answer dialogue before calling the tool. The server executes an invoked `ask` tool directly, so consent must be collected client-side. Do not retry after the user declines.

## `MCP_INJECTION_REJECTED` (`InjectionGuardError`)

- **Cause:** Tool `kind`/`operation` failed `/^[a-z][a-z0-9_.-]*$/`, or a one-line argument key/value contained raw newlines (`\r`/`\n`), `[END]`, `[/BRUD]`, `[BRUD]`, `[CALL`, or a `{/...}` closing tag. A parameter marked `protected: true` has looser rules: newlines and those tokens are allowed, and only its own closing tag (`{/<name>}`) is refused.
- **Fix:** Strip newlines and control tokens from one-line string inputs, or serialize structured data properly. For a protected parameter, remove only a `{/<name>}` sequence from the value; let the serializer add the block.

## `BRUD_PARSE_ERROR` on a call to a protected parameter

- **Cause:** The operation schema marks a parameter `protected: true`, so the kernel requires the `{name}` … `{/name}` form, but the document sent it as `name: value`. The reverse also fails: an unmarked parameter sent as a brace block is refused once any parameter of that operation is marked.
- **Fix:** Let `serializeBrudCall` build the document; it writes marked parameters as blocks and the rest one line. If you build text yourself, check which parameters carry the mark in `tools/list`.

## `MCP_SCHEMA_INVALID` (`SchemaValidationError`)

- **Cause:** Arguments contained an undeclared key (when `additionalProperties !== true`), a missing `required` field, `undefined`, a non-finite number (`NaN`/`Infinity`), or a forbidden key (`__proto__`, `constructor`, `prototype`).
- **Fix:** Match the tool's `inputSchema` from `tools/list` exactly.

## `not allowed by this app's rules`

- **Cause:** The tool is configured as `risk: "block"`, the caller passed `userId` while `actAsUser` is enforced, or the BrudOS kernel/participant refused the operation.
- **Fix:** Check the local stderr log or localhost activity panel (`panelUrl`) for the internal `detail` reason, and verify `brud.mcp.json` and kernel capabilities.
