---
package: "@brud/mcp"
version: "0.1.0"
status: beta
source: src/index.ts
---

# Usage

## 1. Run the Stdio Daemon Bridge via CLI

Create `brud.mcp.json` in your project root:

```json
{
  "name": "my-app",
  "risk": {
    "notes.delete": "block",
    "notes.*": "ask"
  },
  "defaultRisk": "ask"
}
```

Start the bridge:

```bash
npx brud-mcp --config brud.mcp.json --home ./.brud --client claude-desktop
```

The bridge connects to `@brud/daemon` as tier `'ai'`, starts the localhost activity feed panel, and serves MCP JSON-RPC over `stdin`/`stdout` (diagnostic logs go strictly to `stderr`).

The bridge always reuses a running daemon first. If none is running, it resolves a composition from the explicit config path, `<cwd>/brud.config.json`, or `<home>/daemon.json`, then starts `brud-daemon` automatically. When `brud.config.json` is present, a separate daemon terminal is optional.

## 2. Connect Claude Desktop, Claude Code, Cursor, Windsurf, Antigravity, Kilo Code, Hermes Agent, Zed, DeepSeek Harness, or Cline

Use the Brud CLI helper to register your app in a supported MCP client (`claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh`, or `cline`):

1. **Global CLI (recommended):**
   ```bash
   npm install -g @brud/cli
   brud connect claude
   # Or: brud connect claude-code | cursor | windsurf | antigravity [--global] | kilo [--global] | hermes [--global] | zed [--global] | dsh [--global] | cline [--global]
   # Pass --force to overwrite an existing conflicting server entry (a timestamped .bak backup is always saved)
   ```
2. **Local / `npx` fallback:**
   ```bash
   npx @brud/cli connect claude
   ```

Or add the server entry manually to your MCP client configuration:

```json
{
  "mcpServers": {
    "my-app": {
      "command": "npx",
      "args": ["brud-mcp", "--config", "/path/to/brud.mcp.json", "--home", "/path/to/.brud"]
    }
  }
}
```

## 3. Embedded In-Process Stdio (`serveMcp`)

For single-process Node.js apps that already boot a `BrudKernel`:

```ts
import { serveMcp, loadMcpConfig } from '@brud/mcp';

const config = loadMcpConfig(process.cwd());
const handle = await serveMcp(kernel, {
  config,
  capabilities: ['notes.read', 'notes.write'],
  actAsUser: 'owner',
});
```

## 4. Streamable HTTP Server & Stdio Relay

Expose an embedded `BrudKernel` over `127.0.0.1` Streamable HTTP:

```ts
import { serveMcpHttp } from '@brud/mcp';

const httpHandle = await serveMcpHttp(kernel, {
  home: './.brud',
  actAsUser: 'owner',
});
console.log('MCP HTTP:', httpHandle.url);
console.log('Token file:', httpHandle.tokenPath);
```

Bridge a stdio-only client to that running HTTP server:

```ts
import { startStdioHttpRelay } from '@brud/mcp';

const relay = await startStdioHttpRelay({
  url: httpHandle.url,
  home: './.brud',
  appName: 'MyApp',
});
await relay.done;
```

## 5. Native Client Confirmation for `ask` Tools

Tools whose resolved risk is `'ask'` rely on the MCP client to obtain the user's permission before the call. The server does not start an elicitation round trip, so clients that cannot handle server-initiated input still work.

1. **Discovery:** `tools/list` prefixes each `ask` tool description with
   `[Requires user confirmation: Ask the user's permission through your answer/permission dialogue if available, if not, ask normally.]`
   and publishes `annotations: { readOnlyHint: false, destructiveHint: true }`.
2. **Client confirmation:** The AI client presents the action to the user through its own permission or answer dialogue, then calls the tool only after the user agrees.
3. **Execution:** `tools/call` validates and routes the `[BRUD]` call through the standard pipeline, returns the result with `structuredContent` when the result is a plain object, and records `decision: 'ask'` in the activity log.
4. **Denial:** A declined action is never sent to the server, so the activity log contains no execution entry for it.
