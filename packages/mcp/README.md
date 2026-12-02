# `@brud/mcp`

Connect your BrudOS app to Claude Code, Claude Desktop, Cursor, and Windsurf with built-in permission checks, human approval prompts, and live activity logs.

---

## Which mode do I use?

| If your app... | Use this mode | Why |
|---|---|---|
| **Runs BrudOS inside its own Node.js process** (e.g. an Express/HTTP server, CLI, or desktop backend calling `bootKernel(...)`) | **`serveMcpHttp(kernel, { config: 'brud.mcp.json' })`** | Shares the exact same running app and database without starting a second copy. Listens on `127.0.0.1` with an owner-only token. |
| **Runs behind `@brud/daemon`** (a shared background service managed by `brud-daemon`) | **`brud mcp`** (stdio) | Connects to the running background service over encrypted local IPC and exposes your tools to any local AI client over standard input/output. |

---

## Embedded app setup (2 lines)

After your app starts BrudOS with `bootKernel(...)`:

```js
import { serveMcpHttp } from '@brud/mcp';

const mcp = await serveMcpHttp(kernel, { config: 'brud.mcp.json' });
// Point your AI client at mcp.url using the token in mcp.tokenPath
```

Connect Claude Code or Cursor to the running server:

```bash
npx brud connect claude --url http://127.0.0.1:<port>/mcp --token-file .brud/mcp-http.token
```

---

## `brud.mcp.json`

Optional policy file controlling which features AI clients see and which actions need your approval:

```json
{
  "name": "my-app",
  "risk": {
    "ledger.summary": "allow",
    "ledger.void_earning": "block"
  },
  "defaultRisk": "ask"
}
```

- **`allow`**: runs immediately and logs the action.
- **`ask`**: pauses and asks you to approve or deny in the local control panel (`127.0.0.1`).
- **`block`**: refuses the action before it reaches your app.

---

## Scope & Security Notice

- `@brud/mcp` is **local, single-user only** (bound to `127.0.0.1` with an owner-only bearer token). Do not expose it to untrusted networks or shared multi-user deployments until per-user identity mapping is implemented.
- Port and bearer token are persisted under your app's `.brud/` folder so client configs keep working across restarts. Rotate the token explicitly with `npx brud mcp --rotate-token --home .brud`.
