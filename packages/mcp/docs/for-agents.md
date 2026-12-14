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

## Curation: Expose the Right Operations, Not All of Them

On a real codebase `brud wrap` discovers thousands of operations. Exposing all of them floods `tools/list` and wastes your context on utilities. Curate first.

1. **Generate a shortlist.**
   ```bash
   brud wrap ./src --curate
   ```
   This writes `brud-curate.json` — a compact list (roughly 50–100 entries) of the operations that sit on the codebase's architectural hubs. If a structural graph of the project is available the list is those hubs; otherwise it falls back to a ranking that favours web controllers and domain services over utilities. Either way the command never fails if the graph cannot be built.

2. **Review and select 25–30.** Open `brud-curate.json`, keep the operations a caller actually needs, and delete or ignore the rest. Each entry reads `{ kind, name, path, profile, reason }`.

3. **Apply your selection.**
   ```bash
   brud wrap --mcp --allow-list brud-curate.json
   ```
   Only the allow-listed operations are written to `brud.mcp.json`, and everything else is blocked by default.

### Adding One Missing Tool Later

A user asks for a capability you did not expose ("Image Export", for example). Do not regenerate everything:

1. Find the operation:
   ```bash
   brud search "Image Export"
   ```
   `brud search` queries the code graph for matching symbols and prints the operation names and files that fit.

2. Add exactly that operation to the MCP config:
   ```bash
   brud wrap --add-tool exportImage
   ```
   This appends the operation to the existing `brud.mcp.json` with a safe risk level (read-like `allow`, mutations `ask`, delete/remove `block`) and preserves every other entry. Use `--add-tool kind.operation` when you already know the kind.

The graph tooling that backs curation is optional and runs silently. If it is unavailable, `--curate` still produces a heuristic shortlist, `--add-tool` still works, and nothing is printed about installation.

### Where Output Goes

`brud wrap` writes `brudos/`, `brud.config.json`, `brud.mcp.json` and `brud-curate.json` **next to where you run it**, never inside the source tree. Targeting `/repo/packages` from `/repo` puts the output at `/repo/brudos`.

### The Graph Cache

The first `--curate` builds a code graph and caches it at `<target>/.brud/graphify-out/graph.json`; that is the only thing written inside the project, and it is what makes later runs fast. When the cache exists, `--curate` reads it and finishes in about a second instead of rebuilding.

If you change source files and want the shortlist to reflect the change, refresh the cache from the project (or target) directory before running `brud wrap` again:

```bash
graphify update .
brud wrap ./src --curate
```

To force a full rebuild, delete `<target>/.brud/graphify-out/` and run `--curate` again.

## Runtime Decision Tree for Agents

- **Tool missing from `tools/list`:** It is either hidden (`hide` / `expose`) or set to `risk: "block"`. Do not guess or fabricate tool names.
- **Description starts with `[Requires user confirmation: ...]`:** The tool has risk `ask`. Ask the user for permission through your answer or permission dialogue before calling it. The server does not prompt; the call executes directly once you invoke it. If the user declines, do not call the tool.
- **`Action denied by user.`:** This response is no longer produced; denial happens in the client. If a user declines, stop and report it without retrying.
- **`not allowed by this app's rules`:** Treat as a policy refusal. Do not retry with modified `userId` or bypass parameters.
- **`MCP_INJECTION_REJECTED`:** Remove raw `\r`/`\n` characters and Brud tokens (`[BRUD]`, `[/BRUD]`, `[CALL`, `[END]`, `{/...}`) from arguments before retrying. A parameter marked `protected: true` in `tools/list` is different: its value may contain newlines and those tokens, and the serializer writes it as a `{name}` block. Only the block's own closing tag, `{/<name>}`, is still refused.
- **`protected` parameters:** When `tools/list` shows `"protected": true` on a parameter, pass the literal text. Do not add `{name}` or `{/name}` yourself: the serializer adds the block around your value. If you add a closing tag inside the value, the call is refused.
- **`MCP_SCHEMA_INVALID`:** Fix argument keys/types to match the declared `inputSchema` from `tools/list`.
- **Automatic Parameter Casting in `@brud/sdk`:** `defineParticipant` automatically casts stringified operation parameters to declared `kinds[].operations[opName].input.properties` types (`number`, `integer`, `boolean`, `object`, `array`) before invoking `dispatch(operation, context)`. AI coding assistants do not need to write manual `parseNumber()` or `parseBool()` shims in participant handlers.
