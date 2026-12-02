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

const mcp = await serveMcpHttp(kernel, {
  config: 'brud.mcp.json',
  capabilities: ['ledger:read'], // explicit, minimal capabilities granted to AI callers
  actAsUser: 'owner-1',          // optional explicit user context for single-user local apps
  notify: false,                 // optional OS desktop notification for approval links (default: false)
});
// Point your AI client at mcp.url using the token in mcp.tokenPath
```

Connect Claude Desktop, Claude Code, Cursor, or Windsurf to the running server:

```bash
npx brud connect claude --url http://127.0.0.1:<port>/mcp --home .brud
```

---

## Which capabilities does the AI caller get?

By default, AI callers receive **no kernel capabilities (`[]`)**. BrudOS never grants "everything" automatically.

Pass only the minimal `capabilities: string[]` your AI workflows actually need in `serveMcpHttp(kernel, { capabilities: [...] })`. If a participant operation requires a capability that you did not list, the kernel refuses the call even if `brud.mcp.json` sets its risk to `"allow"`.

---

## Single-user context (`actAsUser`)

For local, single-user apps whose participants expect a user identifier, pass `actAsUser: '<userId>'` to `serveMcpHttp`:

```js
await serveMcpHttp(kernel, {
  config: 'brud.mcp.json',
  capabilities: ['ledger:read'],
  actAsUser: 'user-1',
});
```

- `actAsUser` is forwarded to participants as `operation.parameters.userId` (and overrides any `userId` supplied by the AI client).
- `@brud/mcp` **never defaults `actAsUser` silently**. Leave it unset if your app does not need a user context.
- Multi-user identity mapping is tracked in [issue #25](https://github.com/rahatarch/brud/issues/25).

---

## Diagnostics & refusal logs

When a tool call is refused by BrudOS rules or the kernel, the AI client only receives:

> `Refused by this app's BrudOS rules (not by your AI client). The app owner can see the reason in the BrudOS log.`

The internal reason (for example, `PERMISSION_DENIED` for a missing capability) is **never sent to the AI client**. As the app owner, you can inspect the exact reason in:

1. **Host app `stderr`**: look for `[brud-mcp] ... -> refused (<reason>)` lines.
2. **Control panel log**: open the local control panel (`mcp.panelUrl`) or query `GET <panelUrl>/api/state` with the panel bearer token (`<home>/mcp-panel.token`).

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
