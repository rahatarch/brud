---
package: "@brud/mcp"
version: "0.1.0"
status: beta
source: src/index.ts
---

# Guide for AI Coding Assistants

## Checklist: Connect a BrudOS App to MCP

1. **Install `@brud/mcp` (and `@brud/cli` globally for machine-wide `brud`):**
   ```bash
   npm install @brud/mcp
   npm install -g @brud/cli
   ```
   Installing `@brud/cli` globally lets you run `brud connect` directly without package-resolution hurdles (`npx @brud/cli connect` remains available as a zero-install fallback).
2. **Generate `brud.mcp.json` in the project root:**
   ```json
   {
     "name": "my-brud-app",
     "home": "./.brud",
     "expose": ["notes.*"],
     "hide": ["notes.purge"],
     "risk": {
       "notes.list": "allow",
       "notes.get": "allow",
       "notes.delete": "ask"
     },
     "defaultRisk": "ask",
     "ttlMs": 2000
   }
   ```
3. **Provide a composition** for `brud-mcp`, or embed `serveMcp(kernel, { config })` / `serveMcpHttp(kernel, { home: './.brud', actAsUser: 'owner' })` in the host app.
   - The stdio bridge reuses a running daemon first. If none is running, it resolves a composition from the explicit config path, `<cwd>/brud.config.json`, or `<home>/daemon.json`, then starts the background daemon automatically.
   - A cold project with `brud.config.json` therefore needs no separate daemon terminal. `brud init` scaffolds that file, and `brud mcp --home .brud` starts the bridge from the project root.
   - If no composition is resolvable, the bridge throws `MCP_DAEMON_SETUP_ERROR` naming every searched path. Create `brud.config.json` or `daemon.json` before retrying.
4. **Verify tool listing programmatically:**
   ```ts
   import { loadMcpConfig, mapKindsToMcpTools } from '@brud/mcp';
   const config = loadMcpConfig(process.cwd());
   // Compare against kernel.kinds() output
   ```
   Or connect your MCP client (`brud connect claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh`, or `cline`; or `npx @brud/cli connect <client>` without global install) and inspect `tools/list`.

## Runtime Decision Tree for Agents

- **Tool missing from `tools/list`:** It is either hidden (`hide` / `expose`) or set to `risk: "block"`. Do not guess or fabricate tool names.
- **Description starts with `[Requires user confirmation: ...]`:** The tool has risk `ask`. Ask the user for permission through your answer or permission dialogue before calling it. The server does not prompt; the call executes directly once you invoke it. If the user declines, do not call the tool.
- **`Action denied by user.`:** This response is no longer produced; denial happens in the client. If a user declines, stop and report it without retrying.
- **`not allowed by this app's rules`:** Treat as a policy refusal. Do not retry with modified `userId` or bypass parameters.
- **`MCP_INJECTION_REJECTED`:** Remove raw `\r`/`\n` characters and Brud tokens (`[BRUD]`, `[/BRUD]`, `[CALL`, `[END]`, `{/...}`) from arguments before retrying.
- **`MCP_SCHEMA_INVALID`:** Fix argument keys/types to match the declared `inputSchema` from `tools/list`.
- **Automatic Parameter Casting in `@brud/sdk`:** `defineParticipant` automatically casts stringified operation parameters to declared `kinds[].operations[opName].input.properties` types (`number`, `integer`, `boolean`, `object`, `array`) before invoking `dispatch(operation, context)`. AI coding assistants do not need to write manual `parseNumber()` or `parseBool()` shims in participant handlers.
