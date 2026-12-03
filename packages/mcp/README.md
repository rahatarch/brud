# `@brud/mcp`

Connect your BrudOS app to Claude Desktop, Claude Code, Cursor, and Windsurf with server-side permission boundaries, MCP tool annotations, and a live activity log.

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

- `actAsUser` is forwarded to participants as `operation.parameters.userId`.
- `userId` is stripped from the advertised tool schemas and any AI-supplied `userId` is rejected so callers cannot impersonate another user.
- `@brud/mcp` **never defaults `actAsUser` silently**. Leave it unset if your app does not need a user context.
- Multi-user identity mapping is tracked in [issue #25](https://github.com/rahatarch/brud/issues/25).

---

## Risk levels & tool annotations (`brud.mcp.json`)

Optional policy file controlling which operations AI clients see and how they are annotated:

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

In v1, BrudOS follows the standard MCP permission model where the AI client's native tool permission prompt handles human confirmation:

- **`allow`**: runs when called, and is advertised with `readOnlyHint: true, destructiveHint: false`.
- **`ask`**: runs when called, and is advertised with `readOnlyHint: false, destructiveHint: true` so the AI client prompts you before calling it.
- **`block`**: hidden from `tools/list` and refused before `kernel.route` if called directly.

Your AI client decides when to ask you. Set it to ask before running write tools; Auto/always-allow modes skip prompts. Actions set to `block` stay impossible in every mode.

> **Note:** Mapping `allow` / `ask` to `readOnlyHint` / `destructiveHint` is an approximation until operation-level hints ([issue #24](https://github.com/rahatarch/brud/issues/24)) land.

---

## Boot values file (`BRUD_MCP_BOOT_VALUES`)

When running the stdio bridge against `@brud/daemon`, you can supply startup boot options without a UI by setting `BRUD_MCP_BOOT_VALUES` to the path of a JSON file:

- **Format:** a JSON object mapping boot field names to values (passed through unchanged as `kernel.boot` options). If `BRUD_MCP_BOOT_VALUES` is unset, `{}` is sent.
- **Operator allowlist:** the daemon's `clientOptions` allowlist still applies; any disallowed field is rejected by the daemon.
- **Errors:** if the file is missing, unreadable, not valid JSON, or not a JSON object, the bridge exits immediately with an error message naming the path.

---

## Control panel (read-only activity log)

BrudOS starts a local read-only activity log on `127.0.0.1` (`mcp.panelUrl`, protected by an owner-only bearer token in `<home>/mcp-panel.token`) so you can inspect every MCP tool call, warning, and refusal.

When a tool call is refused by BrudOS rules or the kernel, the AI client only receives:

> `Refused by this app's BrudOS rules (not by your AI client). The app owner can see the reason in the BrudOS log.`

The internal reason (for example, `PERMISSION_DENIED` for a missing capability) is **never sent to the AI client**. As the app owner, you can inspect the exact reason in:

1. **Host app `stderr`**: look for `[brud-mcp] ... -> refused (<reason>)` lines.
2. **Activity log panel**: query `GET <panelUrl>/api/state` with the bearer token in `<home>/mcp-panel.token`.

---

## Scope & Security Notice

- `@brud/mcp` is **local, single-user only** (bound to `127.0.0.1` with an owner-only bearer token). Do not expose it to untrusted networks or shared multi-user deployments until per-user identity mapping is implemented.
- On Linux and macOS, token files are created with mode `0600` (owner read/write only). On Windows, where POSIX mode bits do not restrict NTFS access, BrudOS removes inherited permissions and restricts the file ACL to the current user (`icacls /inheritance:r /grant:r <user>:(R,W)`).
- Port and bearer token are persisted under your app's `.brud/` folder so client configs keep working across restarts. Rotate the token explicitly with `npx brud mcp --rotate-token --home .brud`.
