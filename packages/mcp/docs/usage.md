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

## 5. In-Chat Human Approval (MRTR)

When an AI client invokes a tool whose resolved risk is `'ask'` without prior confirmation:

1. **First call (unconfirmed):** `@brud/mcp` logs `pending_confirmation` and returns an `input_required` elicitation prompt (`confirm: boolean`) asking:
   `Action '<toolName>' requires confirmation: <description>. Do you approve?`
2. **User approves:** The client retries with `confirm: true` in `inputResponses` (or `confirmed: true` / `approved: true` in `_meta`, `params`, or `arguments`).
3. **Execution:** `@brud/mcp` strips the confirmation key (unless declared in the tool's `inputSchema`), routes the `[BRUD]` call, and returns the result with `structuredContent` when the result is a plain object.
4. **User denies:** The bridge logs `denied` and returns `{ isError: true, content: [{ type: 'text', text: 'Action denied by user.' }] }`.
