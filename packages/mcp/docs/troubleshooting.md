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

## `Action denied by user.`

- **Cause:** A `risk: "ask"` tool returned an `input_required` confirmation prompt and the user declined or passed `confirm: false` / `confirmed: false`.
- **Fix:** Do not retry automatically without user consent; ask the user how they want to proceed.

## `MCP_INJECTION_REJECTED` (`InjectionGuardError`)

- **Cause:** Tool `kind`/`operation` failed `/^[a-z][a-z0-9_.-]*$/`, or an argument key/value contained raw newlines (`\r`/`\n`), `[END]`, `[/BRUD]`, `[BRUD]`, `[CALL`, or a `{/...}` closing tag.
- **Fix:** Strip newlines and control tokens from string inputs, or serialize structured data properly.

## `MCP_SCHEMA_INVALID` (`SchemaValidationError`)

- **Cause:** Arguments contained an undeclared key (when `additionalProperties !== true`), a missing `required` field, `undefined`, a non-finite number (`NaN`/`Infinity`), or a forbidden key (`__proto__`, `constructor`, `prototype`).
- **Fix:** Match the tool's `inputSchema` from `tools/list` exactly.

## `not allowed by this app's rules`

- **Cause:** The tool is configured as `risk: "block"`, the caller passed `userId` while `actAsUser` is enforced, or the BrudOS kernel/participant refused the operation.
- **Fix:** Check the local stderr log or localhost activity panel (`panelUrl`) for the internal `detail` reason, and verify `brud.mcp.json` and kernel capabilities.
