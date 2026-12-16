---
package: "@brud/cli"
version: "0.1.0"
status: stable
source: src/main.ts
---

# Reference

Exhaustive reference of every subcommand, flag, environment variable, and exit code.

## Global Flags

Every command accepts these flags in addition to its own.

| Flag | Type | Description |
|---|---|---|
| `--json` | boolean | Machine-readable output (compact JSON) |
| `--home <dir>` | value | Daemon home directory (default: `$BRUD_DAEMON_HOME` or `~/.brud`) |
| `--no-color` | boolean | Disable colored output |
| `--help` | boolean | Show help for the command (also `brud <command> --help`) |
| `--version` | boolean | Show CLI version (global only: `brud --version`) |

## Exit Codes

| Code | Name | Meaning |
|---|---|---|
| `0` | `EXIT.ok` | Success |
| `1` | `EXIT.failure` | A problem was found or the command failed |
| `2` | `EXIT.usage` | The command line was wrong (unknown command, missing required argument, unknown flag, flag used incorrectly) |

## Environment Variables

| Variable | Used By | Description |
|---|---|---|
| `BRUD_DAEMON_HOME` | All commands | Daemon home directory (overridden by `--home`) |
| `CLINE_MCP_SETTINGS_PATH` | `connect` (cline) | Override path for Cline global MCP settings file |
| `HOME` | `connect`, `doctor` | User home directory (for default `~/.brud`, client config paths) |
| `APPDATA` | `connect` (Windows) | Windows roaming app data for global client configs |
| `XDG_CONFIG_HOME` | `connect` (Linux) | XDG config directory for global client configs |

## Subcommand Reference

### `brud doctor [config] [--option key=value]`

Read-only check of Node.js, installed packages, WASM cage binary, hardcore services, composition, and daemon home.

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--option <key=value>` | repeat | Boot option for composition analysis (repeatable) |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `config` | no | Path to `brud.config.json` (default: `brud.config.json` in cwd) |

**Examples**:

```bash
brud doctor
brud doctor ./config/prod.json --option env=prod --option debug=true
brud doctor --json
```

---

### `brud init [name] [--kind] [--guest] [--install | --no-install] [--lang <lang>] | brud init --finish [dir]`

Scaffold a project that passes `doctor` and `npm test`.

**Flags**:

| Flag | Type | Description |
|---|---|---|
| `--kind` | boolean | Scaffold a kind-owning participant (adds `examples/<name>.brud`) |
| `--guest` | boolean | Scaffold a sandboxed guest project instead of a full project |
| `--install` | boolean | Run `npm install` in the created project without asking |
| `--no-install` | boolean | Skip `npm install`; project created without `brud.config.json` |
| `--finish` | boolean | Write only `brud.config.json` in an existing project (after `npm install`) |
| `--lang <lang>` | value | Guest language: `as` (AssemblyScript, default), `js`, `ts`, `rust` |

**Positionals**:

| Name | Required | Description |
|---|---|---|
| `name` | no | Project directory name (default: `brud-app`) |
| `dir` | with `--finish` | Project directory to finish (default: cwd) |

**Examples**:

```bash
brud init my-app
brud init my-app --kind --install
brud init guest-demo --guest --lang rust
brud init my-app --no-install
cd my-app && npm install && brud init --finish
```

---

### `brud check [config] [--option key=value]`

Boot the composition in a scratch state and report every problem. Exit 1 on any failure.

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--option <key=value>` | repeat | Boot option for composition analysis (repeatable) |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `config` | no | Path to `brud.config.json` (default: `brud.config.json` in cwd) |

**Examples**:

```bash
brud check
brud check ./config/staging.json --option featureFlag=true
brud check --json
```

---

### `brud run [config] [--daemon] [--state dir] [--cap c] [--tier ui|ai] [--option key=value]`

Boot a kernel (or the daemon with `--daemon`), read one Brud document from stdin to end of input, and route it. Each invocation routes one document; run the command again for another.

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--daemon` | boolean | Start the daemon in this process and route through it |
| `--state <dir>` | value | State directory (default: `.brud/state` beside the composition) |
| `--cap <capability>` | repeat | Host capability for this session (repeatable) |
| `--tier <ui|ai>` | value | Daemon client tier (requires `--daemon`) |
| `--option <key=value>` | repeat | Boot option for composition (repeatable) |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `config` | no | Path to `brud.config.json` (default: `brud.config.json` in cwd) |

**Input**: One Brud document on stdin, read to end of input. The document must carry one `[BRUD]` … `[/BRUD]` wrapper; text after that wrapper is ignored.

**Output**: JSON route result on stdout.

**Examples**:

```bash
brud run
brud run --daemon --tier ai
brud run --cap notes.write --cap notes.read
echo '[BRUD][CALL note create]{ "title": "x" }[END][/BRUD]' | brud run
```

---

### `brud call <text|-> [--file path] [--config path] [--daemon] [--tier ui|ai] [--cap c] [--option key=value]`

Boot, send one Brud document, print the route result, and exit. Exit 1 when the route does not succeed.

**Flags** (beyond global and session flags):

| Flag | Type | Description |
|---|---|---|
| `--file <path>` | value | Read Brud text from file instead of positional argument |

**Positionals**:

| Name | Required | Description |
|---|---|---|
| `text` | yes* | Brud document text, or `-` for stdin (required unless `--file` used) |

*Either `text` or `--file` is required.

**Examples**:

```bash
brud call '[BRUD][CALL note create]{ "title": "x" }[END][/BRUD]'
brud call - < examples/note.brud
brud call --file examples/note.brud
brud call --daemon --tier ui '[BRUD]...[/BRUD]'
brud call --cap notes.write '[BRUD]...[/BRUD]'
```

---

### `brud kinds [config]`

List the kinds and operations the composition owns.

**Flags**: Global only.

**Positional**:

| Name | Required | Description |
|---|---|---|
| `config` | no | Path to `brud.config.json` (default: `brud.config.json` in cwd) |

**Examples**:

```bash
brud kinds
brud kinds ./config/alt.json --json
```

---

### `brud inspect [config] [--cap c]`

List participants, kinds, package exposures, requirements, and resolver capability probes.

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--cap <capability>` | repeat | Probe: does a host holding exactly these capabilities resolve each exposure? (repeatable) |
| `--option <key=value>` | repeat | Boot option for composition analysis (repeatable) |
| `--config <path>` | value | Explicit config path |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `config` | no | Path to `brud.config.json` (default: `brud.config.json` in cwd) |

**Examples**:

```bash
brud inspect
brud inspect --cap notes.write --cap notes.read
brud inspect --json
```

---

### `brud add <name[@version] | ./file.tgz | ./folder> [--dry-run] [--write] [--allow-scripts] [--config path]`

Add a Brud participant package. Inspects the exact tarball without running its code, then installs with `npm install --ignore-scripts` and verifies integrity.

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--dry-run` | boolean | Inspect only; do not install or write composition |
| `--write` | boolean | Write a not-official composition entry for caged packages (only if caged and no `requires.official`) |
| `--allow-scripts` | boolean | Allow `npm install` scripts to run |
| `--config <path>` | value | Explicit composition config path |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `package` | yes | Package spec: `name@version`, `./file.tgz`, or `./folder` |

**Examples**:

```bash
brud add @brud/db@0.1.0
brud add ./my-package.tgz --dry-run
brud add @brud/workspace --write
brud add ./local-pkg --allow-scripts
```

---

### `brud pack [dir] [--out dir] [--verify]` (Experimental)

Build a caged participant package from a guest folder. Supports AssemblyScript, JavaScript/TypeScript (bundled into QuickJS), Rust, or a prebuilt `.wasm`.

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--out <dir>` | value | Output directory (default: `dist` inside the guest folder) |
| `--verify` | boolean | Boot the package in a scratch kernel and verify exposures resolve only for authorized callers |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `dir` | no | Guest folder (default: cwd) |

**Examples**:

```bash
brud pack
brud pack ./guest-demo --out ./dist --verify
```

---

### `brud wrap <target-path> [--out dir] [--config path] [--mcp] [--force] [--dry-run] [--curate] [--add-tool op] [--allow-list file]`

Generate mirrored BrudOS participants and a composition from an existing TypeScript/JavaScript tree. The host source is only read; generated files go under `--out`.

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--out <dir>` | value | Destination for generated participants (default: `./brudos`) |
| `--config <path>` | value | Composition to create or reconcile (default: `./brud.config.json`) |
| `--mcp` | boolean | Also write `brud.mcp.json` with safe risk defaults (`allow` read-like, `ask` mutations and web controllers, `block` delete/remove) |
| `--force` | boolean | Ignore the cache and recompile every unit |
| `--dry-run` | boolean | Report what would be written; change nothing on disk |
| `--curate` | boolean | Write `brud-curate.json`, a 50–100 entry shortlist of the codebase’s hub operations, and print the agent next steps |
| `--allow-list <file>` | value | With `--mcp`, write only the operations selected in a curation manifest (or a JSON array of `kind.operation` keys); everything else is blocked |
| `--add-tool <op>` | value | Append one operation to the existing `brud.mcp.json` with its safe risk level, without recompiling |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `target-path` | no | Source directory to wrap (default: cwd) |

**Behavior**: recursively discovers `.ts`, `.js`, `.mjs`, and `.cjs` source units, skipping tests, specs, declaration files, and `node_modules`; classifies each operation as direct, web, or lifecycle; reuses an incremental cache under `.brud/wrap-cache/`; and writes a fresh generation under `brudos/generations/<id>/` before updating the `brudos/current` pointer and retiring older generations. Generated participants are runnable JavaScript: `.js`, `.mjs`, and `.cjs` sources keep their extension, and `.ts` sources compile to `.participant.js`. The composition references the active generation's artifacts. A project wrapped by an older version keeps its flat `brudos/src` files until the old `brudos/` directory is removed once. The summary lists units scanned, cache hits vs compiled, profile counts, and elapsed milliseconds.

**Curation**: `--curate` narrows thousands of operations to the architectural hubs. When a structural graph of the project can be built it selects the most connected operations; when it cannot, it falls back to heuristic ranking (web controllers and services before utilities). The graph tooling is optional and silent — curation never fails because of it.

**Exit codes**: `0` on success, `1` when the run fails (for example an unreadable target), `2` for a bad command line.

**Examples**:

```bash
brud wrap ./src
brud wrap ./src --mcp
brud wrap ./src --out generated --config ./config/brud.config.json
brud wrap ./src --dry-run
brud wrap ./src --force
brud wrap ./src --curate
brud wrap --mcp --allow-list brud-curate.json
brud wrap --add-tool exportImage
```

---

### `brud search <query> [--target dir]`

Find operation names that match a capability. It queries the cached code graph when one exists and otherwise scans the curation manifest, so it is useful before `--add-tool`.

| Flag | Type | Description |
|---|---|---|
| `--target <dir>` | value | Directory whose graph or manifest is searched (default: cwd) |

**Behavior**: runs `graphify query "<query>" --budget 1000` against the cached graph and returns the top matches with their files. Without a graph it matches against `brud-curate.json`. It writes nothing and never fails.

**Examples**:

```bash
brud search "Image Export"
brud search invoice --target ./src
```

---

### `brud seal [config] [--out file]`

Generate the build seal for a composition (builder runs once per release).

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--out <file>` | value | Output seal file (default: `brud.seal.json` beside the config) |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `config` | no | Path to `brud.config.json` (default: `brud.config.json` in cwd) |

**Examples**:

```bash
brud seal
brud seal ./config/prod.json --out ./build/brud.seal.json
```

---

### `brud mcp [--config path] [--home dir] [--client name] [--url url] [--token-file path] [--app-name name] [--rotate-token]`

Start the `@brud/mcp` stdio bridge for AI clients, or run the stdio-to-HTTP relay, or rotate the bearer token.

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--config <path>` | value | Path to `brud.mcp.json` or directory containing it |
| `--home <dir>` | value | Daemon home (default: `config.home` or `.brud` beside config) |
| `--client <name>` | value | Default client identifier for daemon connections |
| `--url <url>` | value | Run stdio-to-HTTP relay to this `serveMcpHttp` endpoint |
| `--token-file <path>` | value | Token file for HTTP relay (default: `<home>/mcp-http.token`) |
| `--app-name <name>` | value | App name for HTTP relay panel |
| `--rotate-token` | boolean | Rotate the bearer token at `--token-file` (or default) and exit |

**Examples**:

```bash
brud mcp
brud mcp --config ./brud.mcp.json --home ~/.brud --client claude-code
brud mcp --url http://127.0.0.1:3456/mcp --home ~/.brud --token-file ~/.brud/mcp-http.token
brud mcp --rotate-token --token-file ~/.brud/mcp-http.token
```

---

### `brud connect <client> [--global] [--force] [--home dir] [--url url] [--token-file path] [--name server] [--config-file path] [--config path]`

Configure an AI client for BrudOS MCP.

**Supported Clients**:

`claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh` (or `deepseek`), `cline`

**Flags** (beyond global):

| Flag | Type | Description |
|---|---|---|
| `--global` | boolean | Write to global client config (user-level) instead of project config |
| `--force` | boolean | Overwrite an existing conflicting MCP server entry (creates `.bak` backup first) |
| `--home <dir>` | value | Daemon home for stdio command (default: `$BRUD_DAEMON_HOME` or `.brud` in project) |
| `--url <url>` | value | HTTP MCP endpoint (e.g., `http://127.0.0.1:3456/mcp`); writes HTTP entry instead of stdio |
| `--token-file <path>` | value | Token file path for HTTP mode (default: `<home>/mcp-http.token`) |
| `--name <server>` | value | MCP server name/key (sanitized to alphanumeric, `-`, `_`) |
| `--config-file <path>` | value | Explicit target config file path (overrides client default) |
| `--config <path>` | value | Explicit `brud.mcp.json` to read server name from |

**Positional**:

| Name | Required | Description |
|---|---|---|
| `client` | yes | One of the supported clients listed above |

**Examples**:

```bash
brud connect claude
brud connect claude-code --global
brud connect cursor --force --name my-app
brud connect kilo --url http://127.0.0.1:3456/mcp --token-file ~/.brud/mcp-http.token
brud connect zed --global --config ./brud.mcp.json
brud connect cline --json
```

---

## Error Codes (CommandError)

| Code | Command(s) | Meaning |
|---|---|---|
| `PACKAGE_NOT_FOUND` | check, run, call, kinds, inspect, add, pack, seal, mcp | Required peer dependency (`@brud/kernel`, `@brud/sdk`, `@brud/daemon`) not installed |
| `INIT_EXISTS` | init | Target files already exist; refusing to overwrite |
| `ADD_NO_PROJECT` | add | No `package.json` in cwd; run inside a project |
| `ADD_INSTALL_FAILED` | add | `npm install` failed |
| `CONNECT_CONFLICT` | connect | MCP server entry exists and points to a different app; use `--force` or `--name` |
| `USAGE_ERROR` | all | Invalid command line (unknown flag, missing value, etc.) |

---

## Daemon Home Resolution

```
--home <dir> (global flag)
  ↓
$BRUD_DAEMON_HOME
  ↓
~/.brud (Linux/macOS) or %USERPROFILE%\.brud (Windows)
```

The `--home` global flag applies to all commands. The `connect` and `mcp` commands also have their own `--home` flag that takes precedence over the global one for their specific operation.

---

## Client Config Paths (resolveClientConfigPath)

| Client | Global (Linux/macOS) | Global (Windows) | Project-Local |
|---|---|---|---|
| `claude` | `~/Library/Application Support/Claude/claude_desktop_config.json` | `%APPDATA%\Claude\claude_desktop_config.json` | N/A |
| `claude-code` | N/A | N/A | `./.mcp.json` |
| `cursor` | `~/.cursor/mcp.json` | `%USERPROFILE%\.cursor\mcp.json` | N/A |
| `windsurf` | `~/.codeium/windsurf/mcp_config.json` | `%USERPROFILE%\.codeium\windsurf\mcp_config.json` | N/A |
| `antigravity` | `~/.gemini/config/mcp_config.json` | `%USERPROFILE%\.gemini\config\mcp_config.json` | `./.agents/mcp_config.json` |
| `kilo` | `~/.config/kilo/kilo.json` | `%APPDATA%\kilo\kilo.json` | `./kilo.json` / `./kilo.jsonc` / `./.kilo/kilo.json` |
| `hermes` | `~/.hermes/hermes-agent/config.yaml` / `~/.hermes/config.yaml` | `%USERPROFILE%\.hermes\...` | `./config.yaml` / `./.hermes/config.yaml` |
| `zed` | `~/Library/Application Support/Zed/settings.json` | `%APPDATA%\Zed\settings.json` | `./.zed/settings.json` |
| `dsh` / `deepseek` | `~/.config/dsh/harness.yaml` / `~/.dsh/config.yaml` | `%USERPROFILE%\.dsh\...` | `./harness.yaml` / `./dsh.yaml` / `./config.yaml` |
| `cline` | `$CLINE_MCP_SETTINGS_PATH` / `~/.cline/data/settings/cline_mcp_settings.json` / VS Code globalStorage | VS Code globalStorage | `./.cline/mcp_settings.json` |

---

## Backup Mechanism

When `connect` writes to an existing config file, it creates a timestamped backup:

```
<config-file>.YYYY-MM-DDTHH-MM-SS.mmmZ.bak
<config-file>.YYYY-MM-DDTHH-MM-SS.mmmZ-1.bak (if collision)
```

The backup is created before any modification. Use `--json` to see the `backupPath` in output.

---

## JSONC Parsing Safety

`connect` parses client config files (JSON/JSONC) with a custom parser (`parseJsonc` in `src/commands/connect/index.ts`) that:

1. Strips `//` line comments and `/* */` block comments
2. Removes trailing commas before `}` or `]` outside string literals
3. Then calls `JSON.parse`

This allows editing config files with comments and trailing commas safely.
