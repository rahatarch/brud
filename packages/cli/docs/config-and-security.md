---
package: "@brud/cli"
version: "0.1.0"
status: stable
source: src/commands/connect/index.ts
---

# Configuration & Security

How the CLI resolves daemon home, client config paths, protects secrets, and parses config files safely.

## Daemon Home Resolution

The daemon home directory stores token files, the operator config (`daemon.json`), and the MCP HTTP token (`mcp-http.token`).

**Resolution order** (highest priority first):

1. `--home <dir>` global flag (all commands)
2. `$BRUD_DAEMON_HOME` environment variable
3. Platform default:
   - Linux/macOS: `~/.brud`
   - Windows: `%USERPROFILE%\.brud`

**In `connect` and `mcp`**: These commands also accept a command-specific `--home` flag that takes precedence over the global one for their operation.

**In `doctor`**: The daemon home is checked for existence, token file permissions, and operator config validity.

**In `init --guest`**: The guest project's `.brud` folder is created beside the guest's `brud.config.json`.

---

## Client Config Paths

`brud connect` writes MCP server entries to each client's configuration file. Paths differ by client, platform, and `--global` flag.

### Global Configs (per user, `--global`)

| Client | Linux/macOS | Windows |
|---|---|---|
| `claude` | `~/Library/Application Support/Claude/claude_desktop_config.json` | `%APPDATA%\Claude\claude_desktop_config.json` |
| `cursor` | `~/.cursor/mcp.json` | `%USERPROFILE%\.cursor\mcp.json` |
| `windsurf` | `~/.codeium/windsurf/mcp_config.json` | `%USERPROFILE%\.codeium\windsurf\mcp_config.json` |
| `antigravity` | `~/.gemini/config/mcp_config.json` | `%USERPROFILE%\.gemini\config\mcp_config.json` |
| `kilo` | `~/.config/kilo/kilo.json` (or `$XDG_CONFIG_HOME/kilo/kilo.json`) | `%APPDATA%\kilo\kilo.json` |
| `hermes` | `~/.hermes/hermes-agent/config.yaml` (fallback: `~/.hermes/config.yaml`) | `%USERPROFILE%\.hermes\...` |
| `zed` | `~/Library/Application Support/Zed/settings.json` | `%APPDATA%\Zed\settings.json` |
| `dsh` / `deepseek` | `~/.config/dsh/harness.yaml` (fallback: `~/.dsh/config.yaml`) | `%USERPROFILE%\.dsh\config.yaml` |
| `cline` | `$CLINE_MCP_SETTINGS_PATH` or `~/.cline/data/settings/cline_mcp_settings.json` or VS Code globalStorage | VS Code globalStorage |

### Project-Local Configs (no `--global`)

| Client | Path |
|---|---|
| `claude` | N/A (Claude Desktop only has global config) |
| `claude-code` | `./.mcp.json` |
| `cursor` | N/A |
| `windsurf` | N/A |
| `antigravity` | `./.agents/mcp_config.json` |
| `kilo` | `./kilo.json` → `./kilo.jsonc` → `./.kilo/kilo.json` (first existing) |
| `hermes` | `./config.yaml` → `./.hermes/config.yaml` (first existing) |
| `zed` | `./.zed/settings.json` |
| `dsh` / `deepseek` | `./harness.yaml` → `./dsh.yaml` → `./config.yaml` (first existing) |
| `cline` | `./.cline/mcp_settings.json` |

**Note**: For `claude`, `cursor`, `windsurf`, `zed`, `dsh` project-local is not supported; use `--global`.

---

## Backup Mechanism

Before modifying an existing client config file, `connect` creates a timestamped backup:

```bash
<config-file>.YYYY-MM-DDTHH-MM-SS.mmmZ.bak
```

If a backup with that timestamp already exists, a numeric suffix is added:

```bash
<config-file>.YYYY-MM-DDTHH-MM-SS.mmmZ-1.bak
<config-file>.YYYY-MM-DDTHH-MM-SS.mmmZ-2.bak
```

The backup is created via `fs.copyFileSync` before any write. The backup path is reported in `--json` output and in human-readable output.

**Example**:

```bash
brud connect cursor --global
```

```
Connected cursor to BrudOS MCP (brud, stdio).
Config: /home/user/.cursor/mcp.json
Backup: /home/user/.cursor/mcp.json.2025-01-15T12-30-45.123Z.bak
```

---

## Token Files & Permissions

### Daemon Token Files

Located in the daemon home (`~/.brud` by default):

- `mcp-http.token` — Bearer token for MCP HTTP (`serveMcpHttp`) and stdio-to-HTTP relay
- `daemon.token` — Daemon operator token (created by daemon on first start)

**Permissions** (Linux/macOS only): Token files must be owner-readable only (mode `0600`). `brud doctor` checks this and reports `fail` if other users can read them.

**Fix**:

```bash
chmod 600 ~/.brud/mcp-http.token ~/.brud/daemon.token
```

Or delete them; the daemon/CLI will issue fresh ones on next start.

### MCP HTTP Bearer Token

When using HTTP mode (`connect --url` or `mcp --url`), the token file contains a random bearer token. Clients must provide it via the `Authorization: Bearer <token>` header.

- `claude-code`: uses `Bearer ${BRUD_MCP_TOKEN}` (env var interpolation)
- Others: use `Bearer ${env:BRUD_MCP_TOKEN}` (MCP spec env var syntax)

Set in your shell before starting the client:

```bash
export BRUD_MCP_TOKEN=$(cat ~/.brud/mcp-http.token)
```

Or configure the client to read from the token file path.

---

## JSONC Parsing Safety

Client config files (JSON for most, YAML for `hermes`/`dsh`) are parsed with safety:

### JSON/JSONC (`parseJsonc` in `src/commands/connect/index.ts:21-99`)

The parser handles:

1. **Line comments**: `// comment` — stripped entirely
2. **Block comments**: `/* comment */` — stripped entirely
3. **Trailing commas**: Removed before `}` or `]` outside string literals

```jsonc
{
  "mcpServers": {
    "brud": {
      "command": "brud",
      "args": ["mcp", "--home", "~/.brud"],  // trailing comma OK
    },
  },  // trailing comma OK
}
```

The parser tracks string literal state to avoid stripping comments/commas inside strings. After cleaning, it calls `JSON.parse`.

### YAML (`hermes`, `dsh`)

Uses standard YAML parsing (no custom parser). Comments and trailing commas are native YAML features.

---

## MCP Server Entry Structure

### Stdio Entry (default)

Written for `claude`, `claude-code`, `cursor`, `windsurf`, `zed`, `cline`, `kilo`, `antigravity`:

```json
{
  "command": "brud",
  "args": [
    "mcp",
    "--config", "./brud.mcp.json",
    "--home", "/absolute/path/to/.brud",
    "--client", "cursor"
  ],
  "env": {}
}
```

- `command` resolved by `resolveStdioCommand`: prefers local `node_modules/.bin/brud`, falls back to `npx -y @brud/cli@<version>`
- On Windows: prefers `.cmd` wrapper, then `.js` via `node`, then `npx`
- `--home` is always absolute
- `--client` identifies the connecting client for daemon tier selection

### HTTP Entry (`--url`)

Written when `--url http://127.0.0.1:port/mcp` is given:

| Client | Entry Format |
|---|---|
| `claude-code` | `{ "type": "http", "url": "...", "headers": { "Authorization": "Bearer ${BRUD_MCP_TOKEN}" } }` |
| `cursor`, `hermes`, `zed` | `{ "url": "...", "headers": { "Authorization": "Bearer ${env:BRUD_MCP_TOKEN}" } }` |
| `cline` | `{ "type": "streamableHttp", "url": "...", "headers": { "Authorization": "Bearer ${env:BRUD_MCP_TOKEN}" }, "disabled": false, "autoApprove": [] }` |
| `kilo` | `{ "type": "remote", "url": "...", "headers": { "Authorization": "Bearer ${env:BRUD_MCP_TOKEN}" }, "enabled": true }` |
| `antigravity`, `windsurf`, `dsh` | `{ "serverUrl": "...", "headers": { "Authorization": "Bearer ${env:BRUD_MCP_TOKEN}" } }` |
| `claude` (Desktop) | Special: writes a **stdio relay entry** that runs `brud mcp --url ...` locally, so Claude Desktop (stdio-only) can reach the HTTP endpoint |

---

## Config File: `brud.mcp.json`

Read by `mcp` and `connect` (via `loadMcpConfig` from `@brud/mcp`). Location:

1. `--config <path>` explicit
2. `./brud.mcp.json` in cwd
3. `../brud.mcp.json` (parent of daemon home)
4. Default: `{ name: 'app', risk: {}, defaultRisk: 'ask', ttlMs: 2000 }`

**Schema**:

```json
{
  "name": "my-app",
  "risk": {
    "note.create": "allow",
    "note.delete": "block"
  },
  "defaultRisk": "ask",
  "ttlMs": 2000,
  "hide": ["internal.*"],
  "expose": ["note.*"]
}
```

- `risk` / `defaultRisk`: `allow` (no confirmation), `ask` (human confirmation), `block` (refuse)
- `hide` / `expose`: glob patterns on `kind.operation`; `hide` has precedence

---

## Security Boundaries

- **Token files**: Never printed in output (only paths). `--json` output includes `tokenFile` path, not token value.
- **Daemon handshake**: `run --daemon` and `call --daemon` start the daemon in-process; a separate `brud` process cannot attach to it.
- **No back doors**: The CLI uses only public kernel/daemon/SDK APIs. It has no privileged access.
- **Install integrity**: `brud add` verifies the installed tarball matches the inspected integrity (lockfile or tarball hash).
- **Config backup**: Always created before modification; never overwritten without `--force`.
