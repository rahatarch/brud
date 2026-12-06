---
package: "@brud/mcp"
version: "0.1.0"
status: beta
source: src/index.ts
---

# Configuration & Security

## Configuration Schema

`loadMcpConfig(configOrDir)` reads `brud.mcp.json` (or a specified `.json` file). If the JSON root contains an `mcp` object (such as inside `brud.config.json`), that nested object is used. Missing files fall back to `DEFAULT_MCP_CONFIG`.

| Field | Type | Default | Description |
|:--|:--|:--|:--|
| `name` | `string` | `'app'` | MCP server name and default client label. |
| `home` | `string` | `${cwd}/.brud` | Directory for daemon socket/config, HTTP token, and panel lock files. |
| `configPath` | `string` | `undefined` | Optional Brud app config path passed to `kernel.boot`. |
| `expose` | `string[]` | `undefined` | Allowlist of `kind.operation` glob patterns to expose. |
| `hide` | `string[]` | `undefined` | Denylist of `kind.operation` glob patterns (evaluated before `expose`). |
| `risk` | `Record<string, RiskLevel>` | `{}` | Exact or wildcard (`*`) risk overrides per `kind.operation`. |
| `defaultRisk` | `'allow' \| 'ask' \| 'block'` | `'ask'` | Fallback risk for non-read operations without a `risk` rule. |
| `ttlMs` | `number` | `2000` | Private `tools/list` cache hint TTL in milliseconds (`>= 0`). |

Optional environment variable: `BRUD_MCP_BOOT_VALUES` points to a JSON object file passed as boot `options` to `kernel.boot`.

## Risk Levels & `READ_LIKE_PREFIXES`

Every exposed operation resolves to one of three risk levels (`resolveRiskLevel`):

- **`allow`:** Executes immediately (`readOnlyHint: true`, `destructiveHint: false`).
- **`ask`:** Relies on native client confirmation. `tools/list` prefixes the description with `[Requires user confirmation: Ask the user's permission through your answer/permission dialogue if available, if not, ask normally.]` and publishes `readOnlyHint: false` with `destructiveHint: true`. `tools/call` executes directly and records `decision: 'ask'`; the server never starts an elicitation round trip.
- **`block`:** Hidden from `tools/list` and refused if called.

Resolution order:
1. Exact `kind.operation` match in `risk`.
2. Wildcard (`*`) pattern match in `risk`.
3. `READ_LIKE_PREFIXES` (`list`, `get`, `read`, `search`, `find`, `view`, case-insensitive operation prefix) -> `'allow'`.
4. `defaultRisk` (defaults to `'ask'`).

## Security Controls

- **Strict `'ai'` Tier (`assertAiTier('ai')`):** Daemon connections are restricted to tier `'ai'` (`DaemonConnectionSetupError` if any other tier is requested).
- **Injection Protection (`serializeBrudCall`):** Rejects raw `\r`/`\n`, forbidden control tokens (`[END]`, `[/BRUD]`, `[BRUD]`, `[CALL`), brace closing tags (`/\{\/[a-zA-Z0-9_.-]+\}/`), prototype-pollution keys (`__proto__`, `constructor`, `prototype`), and undeclared schema keys.
- **Private Refusal (`PRIVATE_REFUSAL_MESSAGE`):** Blocked operations, `actAsUser` spoofing (`userId` in arguments), and kernel/daemon refusals return `"not allowed by this app's rules"` to the AI client while keeping internal details in the local audit log.
- **Secret Redaction (`redactSecrets`):** Recursively masks argument keys matching `/(secret|password|token|api[_-]?key|encryptionKey)/i` with `'[REDACTED]'` before storing or printing logs.
- **Localhost & Token Isolation:** `serveMcpHttp` and `panelServer` bind strictly to `127.0.0.1`, validate `Host` and `Origin` headers, and store bearer tokens (`<home>/mcp-http.token`, `<home>/mcp-panel.token`) with owner-only `0o600` permissions (or Windows `icacls`).
