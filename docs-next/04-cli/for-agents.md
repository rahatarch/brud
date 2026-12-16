---
package: "@brud/cli"
version: "0.1.0"
status: stable
source: src/main.ts
---

# For Agents

Precise instructions for AI coding assistants working with the Brud CLI.

## Preconditions

- Node.js `>=22` is installed.
- You are in a folder with a `package.json` (for project commands) or an empty folder (for `init`).
- For execution commands (`check`, `run`, `call`, `kinds`, `inspect`, `add`, `pack`, `seal`, `mcp`): `@brud/kernel` and `@brud/sdk` are installed in the project. `@brud/daemon` for daemon-backed commands.

## Ordered Workflows

### 0. Wrap an Existing Codebase (Fastest Onboarding)

The fastest way to make an existing TypeScript/JavaScript codebase reachable through BrudOS is one command. It reads the source tree, writes mirrored participants and a composition, and changes none of the host code.

```bash
cd your-project
brud wrap ./src --mcp
```

**Expected**: A summary naming units scanned, cache hits vs compiled, profile counts, and elapsed milliseconds. Generated participants appear under `./brudos/generations/<id>/` (the active generation is named by `./brudos/current`), a composition at `./brud.config.json`, and an MCP config at `./brud.mcp.json`.

**Then**: `brud check` boots the generated composition and reports problems with a cause and a fix. Re-run `brud wrap ./src` after code changes; unchanged units are cache hits.

**On `brud wrap` naming no units**: confirm the target holds `.ts`, `.js`, `.mjs`, or `.cjs` files with exported functions; tests, specs, declaration files, and `node_modules` are skipped.

**On a composition that fails `brud check`**: install `@brud/kernel` and `@brud/sdk` in the project so wrap can list the kernel's hardcore services, then re-run `brud wrap`.

### 1. Scaffold a New Project

```bash
# Full project (kind-owning participant)
brud init my-app --kind --install
cd my-app
npm test

# Guest project (sandboxed WASM participant)
brud init guest-demo --guest --lang ts --install
cd guest-demo
npm test
```

**Expected**: Project created, dependencies installed, `npm test` passes.

**On `PACKAGE_NOT_FOUND`**: Run `npm install @brud/kernel @brud/sdk` then `brud init --finish`.

### 2. Verify Environment & Composition

```bash
brud doctor
```

**Decision tree**:
- Exit 0 → Proceed.
- Exit 1, `fail` on `kernel`/`sdk`/`daemon` → `npm install @brud/kernel @brud/sdk @brud/daemon`, re-run.
- Exit 1, `fail` on `cage` → `npm install @brud/kernel@latest`, re-run.
- Exit 1, `fail` on `composition` → Run `brud check` for details.
- Exit 1, `fail` on `daemon.config` → Run `brud run --daemon` once to write safe `daemon.json`, re-run.
- Exit 1, `fail` on `daemon.tokens` → `chmod 600 ~/.brud/*.token`, re-run.

```bash
brud check
```

**Decision tree**:
- Exit 0 → Composition boots cleanly.
- Exit 1 → Run `brud inspect` to see kinds, participants, exposures, and resolver probes. Fix `brud.config.json` per findings.

### 3. Connect an AI Client

```bash
# Global (user-level) config — recommended for desktop clients
brud connect claude --global
brud connect cursor --global
brud connect zed --global

# Project-local config — for editors/IDEs with project configs
brud connect claude-code
brud connect kilo
```

**On `CONNECT_CONFLICT`**:

```bash
# Option A: Force overwrite (backup created)
brud connect <client> --force

# Option B: Use different server name
brud connect <client> --name my-project
```

**For HTTP mode** (requires running `serveMcpHttp`):

```bash
# Terminal 1: Start HTTP server
brud mcp --config ./brud.mcp.json --home ~/.brud
# Note the printed URL, e.g., http://127.0.0.1:3456/mcp

# Terminal 2: Connect client to HTTP endpoint
brud connect claude-code --url http://127.0.0.1:3456/mcp --token-file ~/.brud/mcp-http.token
# Set BRUD_MCP_TOKEN in shell/client env, restart client
```

### 4. Run / Call Brud Text

```bash
# One document per invocation, read from stdin to end of input
brud run

# Single call (exits after one document)
brud call '[BRUD][CALL note create]{ "title": "x" }[END][/BRUD]'
brud call --file examples/note.brud

# Daemon-backed
brud run --daemon --tier ai
brud call --daemon --tier ui '[BRUD]...[/BRUD]'

# With host capabilities
brud call --cap notes.write '[BRUD]...[/BRUD]'
```

**Exit codes**:
- 0 → Route succeeded.
- 1 → Route failed (check JSON output for `status: "failure"` and `error.code`).
- 2 → Usage error (fix command line).

### 5. Inspect Kinds & Participants

```bash
brud kinds              # List kinds and operations
brud inspect            # Full inspection with resolver probes
brud inspect --cap notes.write  # Probe with specific capabilities
brud inspect --json     # Machine-readable
```

### 6. Add a Participant Package

```bash
# Inspect only (dry run)
brud add @brud/db@0.1.0 --dry-run

# Install and add to composition (caged, not-official only)
brud add @brud/db --write

# Install with scripts allowed
brud add @brud/db --allow-scripts
```

**Decision tree**:
- Exit 0, `dry-run` → Safe to install.
- Exit 1, `NOT_A_PARTICIPANT` / `KERNEL_RANGE_MISMATCH` / `EXPOSURE_COLLISION` → Fix or choose different package.
- Exit 0, `--write` → Entry added to `brud.config.json` as `official: false`.
- After install → Run `brud check` to verify composition boots.

### 7. Build a Caged Participant (Experimental)

```bash
cd guest-demo
brud pack --verify
```

**Output**: `dist/participant.wasm`, `dist/brud.participant.json` (with SHA-256).

**On `PACK_COMPILE_FAILED`**: Check guest code for Node imports, async handlers, or bundle size > 256 KiB.

**On `PACK_REQUIRES_OFFICIAL`**: Remove `requires` from `brud.participant.src.json` or build as official native outside `pack`.

### 8. Generate Build Seal (Builder Release)

```bash
brud seal --out ./brud.seal.json
```

**Output**: Seal file + digest. Pass both to kernel at boot:

```js
bootKernel(config, { seal: { path: '<seal-file>', digest: '<digest>' } })
```

### 9. Start MCP Bridge

```bash
# Stdio bridge (for AI clients via stdio)
brud mcp

# Stdio-to-HTTP relay (for Claude Desktop → HTTP server)
brud mcp --url http://127.0.0.1:3456/mcp --home ~/.brud --token-file ~/.brud/mcp-http.token

# Rotate HTTP bearer token
brud mcp --rotate-token --token-file ~/.brud/mcp-http.token
```

## Error Code Handling

| Code | Command(s) | Agent Action |
|---|---|---|
| `EXIT.usage` (2) | All | Fix command line per `brud <command> --help` |
| `PACKAGE_NOT_FOUND` | check, run, call, kinds, inspect, add, pack, seal, mcp | `npm install @brud/kernel @brud/sdk [@brud/daemon]` |
| `INIT_EXISTS` | init | Choose different name or delete existing files |
| `ADD_NO_PROJECT` | add | `cd` to project with `package.json` |
| `ADD_INSTALL_FAILED` | add | Check npm error, fix network/registry, retry |
| `CONNECT_CONFLICT` | connect | `--force` or `--name <other>` |
| `NOT_A_PARTICIPANT` | add | Package is not a Brud participant |
| `KERNEL_RANGE_MISMATCH` | add | Align kernel versions or find compatible package |
| `EXPOSURE_COLLISION` | add | Remove conflicting participant or rename exposure |
| `PACK_COMPILE_FAILED` | pack | Remove Node imports, async, reduce bundle size |
| `PACK_REQUIRES_OFFICIAL` | pack | Remove `requires` or build official native |
| `MCP_DAEMON_SETUP_ERROR` | run --daemon, mcp | Check `daemon.json` composition path, run `brud run --daemon` |
| `WASM_CAGE_NATIVE_UNAVAILABLE` | doctor | Reinstall `@brud/kernel`; if platform unsupported, caged participants won't run |

## Automated Decision Tree (Pseudocode)

```
function ensureProject():
  if not exists("package.json"):
    brud init my-app --kind --install
    cd my-app
  if not exists("node_modules/@brud/kernel"):
    npm install @brud/kernel @brud/sdk @brud/daemon

function verify():
  result = brud doctor --json
  if result.exitCode == 1:
    for finding in result.findings:
      if finding.status == "fail":
        handleFinding(finding)
  brud check --json  # must exit 0

function handleFinding(finding):
  switch finding.id:
    case "kernel", "sdk", "daemon": npm install @brud/kernel @brud/sdk @brud/daemon
    case "cage": npm install @brud/kernel@latest
    case "daemon.config": brud run --daemon (once)
    case "daemon.tokens": chmod 600 ~/.brud/*.token
    case "composition": brud inspect --json -> fix brud.config.json

function connectClient(client, mode="global"):
  if mode == "http":
    startHttpServer()  # brud mcp --config ...
    brud connect client --url <url> --token-file <path>
    setEnv("BRUD_MCP_TOKEN", readTokenFile())
  else:
    brud connect client --global
    if exitCode == 1 and errorCode == "CONNECT_CONFLICT":
      brud connect client --global --force

function runBrudText(text, opts={}):
  cmd = "brud call"
  if opts.daemon: cmd += " --daemon --tier " + (opts.tier || "ui")
  if opts.caps: cmd += " " + opts.caps.map(c => "--cap " + c).join(" ")
  if opts.file: cmd += " --file " + opts.file
  else: cmd += " " + shellQuote(text)
  return exec(cmd)
```

## JSON Output Contract

When `--json` is used:
- **stdout**: Single JSON object per command (`run` routes one document).
- **stderr**: Human-readable diagnostics, warnings, brand (never JSON).
- **Exit code**: 0/1/2 as documented.

**`doctor` / `check` / `inspect` / `add` / `pack` / `connect` `--json` output**:

```json
{
  "ok": true,
  "findings": [...],
  "hasFailure": false
}
```

**`call` / `run` `--json` output**:

```json
{
  "status": "success|failure",
  "result": {...},
  "error": { "code": "...", "message": "..." }
}
```

**`connect` `--json` output**:

```json
{
  "ok": true,
  "client": "cursor",
  "mode": "stdio|http",
  "serverName": "brud",
  "configPath": "/abs/path",
  "url": "...",
  "envVar": "BRUD_MCP_TOKEN",
  "tokenFile": "/abs/path",
  "backupPath": "/abs/path"
}
```

## Verification Checklist for Agents

After any workflow, verify:

- [ ] `brud doctor` exits 0
- [ ] `brud check` exits 0
- [ ] `npm test` passes
- [ ] `brud call` with a sample document exits 0
- [ ] Connected client shows BrudOS MCP tools (if applicable)

## What Agents Must Not Do

- Do not edit `official: true` in `brud.config.json` — print the line for human review.
- Do not assume daemon is running — start with `brud run --daemon` or `brud mcp`.
- Do not parse human-readable output — use `--json`.
- Do not hardcode daemon home — use `$BRUD_DAEMON_HOME` or `--home`.
- Do not commit token files (`.token`, `.bak`) — they are in `.gitignore`.
