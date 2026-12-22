---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/understand.ts
---

# Usage

## Set up an AI client

```bash
npx @brud/agent setup
```

Setup asks which AI client you want to use, writes that client's MCP config with a `brud-agent` stdio server entry, backs up any existing config first, and prints a summary (client, config path, backup path when present): `Ready — open your AI client and prompt it.`

Non-interactive flags:

```bash
npx @brud/agent setup --client cursor
npx @brud/agent setup --client claude-code --config-file ./mcp.json
npx @brud/agent setup --client zed --global
```

Supported clients: `claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh`, `deepseek` (alias of `dsh`), and `cline`. Each preset uses the same config path, section key, and entry shape as `brud connect`, but the entry launches the agent's own stdio server: when `brud-agent` is locally resolvable (project `node_modules/.bin` or an installed `@brud/agent` entrypoint), setup writes that command; otherwise (not installed, or running under npx/tmp) it writes the fallback `npx -y @brud/agent@<version>`. An existing matching `brud-agent` entry is left in place and reported as already registered; other config entries are preserved, and an existing config is backed up to a timestamped `.bak` file before writing.

## Start the MCP server

```bash
brud-agent
```

`brud-agent` speaks newline-delimited JSON-RPC on stdin/stdout. Point an MCP client at it, or run it directly for debugging. `brud_init` needs the Brud CLI (`brud` on `PATH`, or `BRUD_CLI_PATH`). `brud_analyze` needs Graphify; when `graphify` is not on `PATH`, it installs the `graphifyy` package itself through pipx, then uv.

## Initialize a project

```json
{ "name": "brud_init", "arguments": { "path": "/work/demo", "install": false } }
```

`path` is the project directory. The participant name is the folder's base name, tidied the same way `brud init` does. `install` defaults to `false`.

If `configWritten` is `false`, the kernel was not installed. Run `npm install` in the project and `brud init --finish` before using it.

## Understand the codebase

The understand phase is three steps: analyze, read or skip every group, then save judgments.

### 1. Analyze

```json
{ "name": "brud_analyze", "arguments": { "path": "/work/demo", "groupSize": 500 } }
```

Graphify builds a code graph under `.brudos/cache/`. When `graphify` is missing, the agent runs `pipx install graphifyy`, then `uv tool install graphifyy`, and re-checks the binary. If the install succeeds but the new binary is not yet on `PATH`, the agent looks in the known install directories (pipx, uv, `~/.local/bin`, `~/.cargo/bin`, and their environment overrides) and uses the absolute path it finds. The agent compresses the graph to nodes `{ label, file, degree }` and edges `{ from, to, relation }`, then slices the nodes into numbered groups of `groupSize` (default 500). The total is fixed at slice time.

Result: `{ ok, totalNodes, totalEdges, totalGroups, groupSize, graphPath, groupsPath, manifestPath, graphify }`, where `graphify` reports `{ installedNow, command, version, path }` so a caller can see whether this call installed the tool, which command ran, and which graphify path was used.

### 2. Read or skip every group

```json
{ "name": "brud_graph_read", "arguments": { "path": "/work/demo", "group": 1 } }
```

Returns the group's nodes and the edges touching them, and marks the group `read`. To skip a group deliberately:

```json
{ "name": "brud_graph_read", "arguments": { "path": "/work/demo", "group": 2, "skip": true } }
```

A skipped group returns no nodes or edges and is marked `skipped`. Skipping satisfies the save gate exactly as reading does, but is recorded distinctly.

An out-of-range group returns `GROUP_OUT_OF_RANGE` with the valid range, for example `Group 99 out of range. Valid groups: 1..21.`

### 3. Save judgments

```json
{
  "name": "brud_judge_save",
  "arguments": {
    "path": "/work/demo",
    "judgments": [
      { "operation": "openInvoice", "file": "src/invoice.ts", "decision": "expose", "reason": "public API" },
      { "operation": "formatDate", "file": "src/utils.ts", "decision": "internal", "reason": "utility" }
    ]
  }
}
```

The gate runs first. If any group is neither read nor skipped, nothing is saved and the error is:

```text
Group 1 not read. Read it or confirm the skip is intentional.
```

When the gate passes, each judgment is keyed by `file` + `operation`, hashed from the file's current content, and written to `.brudos/judgments.json`. The result is `{ ok, saved, refused, judgmentsPath }`.

## Expose the judgments

### 1. Wrap

```json
{ "name": "brud_wrap", "arguments": { "path": "/work/demo" } }
```

`brud_wrap` reads `.brudos/judgments.json`, keeps the entries whose `decision` is `expose`, and turns each into a `kind.operation` key. The kind is derived from the file exactly as the wrap compiler does: the base name stem, lower-cased, hyphenated, then stripped of hyphens (`src/usersService.ts` with `listUsers` becomes `usersservice.listUsers`). The keys are written to `.brudos/wrap-allow-list.json` as a plain JSON array, then the agent runs:

```bash
brud wrap . --mcp --allow-list <project>/.brudos/wrap-allow-list.json --json
```

That writes `brud.config.json`, the `brudos/` output tree, and `brud.mcp.json`. The result is `{ ok, exposedCount, noOp, allowListPath, mcpConfigPath, cliSummary, cliExitCode, error? }`.

If no judgment is marked `expose`, the tool is a clean no-op (`noOp: true`, no CLI run). A missing judgment file returns `NOT_JUDGED`; a failed wrap returns `WRAP_FAILED`.

### 2. List what is exposed

```json
{ "name": "brud_list_exposed", "arguments": { "path": "/work/demo" } }
```

Read-only. Reads the written `brud.mcp.json` and `brud.config.json` and reports every risk entry: operation key, derived MCP tool name, risk level (`allow`/`ask`/`block`), whether it is exposed, the default risk, any `expose`/`hide` policy, and the composition services. Wildcard keys (for example `*.purge`) report `toolName: null` because they do not map to one tool.

## Inspect the project

```json
{ "name": "brud_inspect", "arguments": { "path": "/work/demo", "capabilities": ["vault:read"] } }
```

Read-only. Resolves `path` (a project directory or the composition file) and runs `brud inspect <brud.config.json> --json`, adding one `--cap` per entry in `capabilities`. The CLI boots the composition in a scratch kernel, so the project needs `@brud/kernel` installed.

Result: `{ ok, target, configPath, participants, kinds, packages, findings?, cliExitCode?, error? }`. `participants` are `{ id, tier, initialized }`, `kinds` are `{ kind, description?, operations? }`, and `packages` carry their exposures and capability probes (`resolves.none`, `resolves.policy`, and `resolves.given` when a capability was supplied).

A missing composition returns `NO_COMPOSITION`; a failed inspect returns `INSPECT_FAILED` with the first failing finding's cause.

## Verify the project

### Check the composition

```json
{ "name": "brud_check", "arguments": { "path": "/work/demo" } }
```

Runs `brud check <brud.config.json> --json`. The CLI boots the composition in a scratch kernel and returns its checklist. Pass `options: ["key=value"]` to mirror repeated `--option` flags.

Result: `{ ok, target, configPath, findings, cliExitCode?, error? }`, where each finding is `{ id, title, status, cause?, fix? }`. A failing checklist returns `ok: false` with the findings intact.

### Check the machine and daemon

```json
{ "name": "brud_doctor", "arguments": { "path": "/work/demo", "home": "/work/demo/.brud" } }
```

Runs `brud doctor <brud.config.json> --json` and returns machine, composition, and daemon findings in the same shape as `brud_check`.

### Verify everything in one call

```json
{ "name": "brud_verify", "arguments": { "path": "/work/demo", "home": "/work/demo/.brud" } }
```

Runs both `brud_check` and `brud_doctor` and returns one report: `{ ok, target, configPath, verdict: 'pass' | 'fail', checks: { check, doctor }, failures }`. Each check entry is the same findings result returned by its individual tool. `failures` names every failing finding with its `source` (`check` or `doctor`); if a CLI command failed without findings, an entry carries that wrapper's error. Warnings and info findings do not fail the verdict.

### Route a Brud document

```json
{
  "name": "brud_call",
  "arguments": {
    "path": "/work/demo",
    "text": "[BRUD]\n[CALL note list]\n[END]\n[/BRUD]"
  }
}
```

Runs `brud call <text> --json`. Provide `text` or `file`; optional flags mirror the CLI (`config`, `state`, `daemon`, `tier`, `home`, `capabilities`, `options`). Result: `{ ok, target, configPath, status, operations, dispatched, failed, parseError?, cliExitCode?, error? }`. A route that does not succeed exits 1 and is still returned with `ok: false` and its operations.

## Connect a client

```json
{
  "name": "brud_connect",
  "arguments": {
    "path": "/work/demo",
    "client": "cursor",
    "configFile": "/work/demo/.cursor/mcp.json",
    "home": "/work/demo/.brud"
  }
}
```

Runs `brud connect <client> --json`, writing the client's MCP config and a `.bak` backup when the file already exists. `client` is one of `claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh`, `deepseek`, `cline`. The result reports `{ ok, client, mode, serverName, configPath, url?, envVar?, tokenFile?, backupPath?, cliExitCode?, error? }`.

Pass `configFile` (and `home`) to keep the write inside a known location; the CLI's default client paths and `global: true` write the user's real client config.

## State

```text
.brudos/
  manifest.json                     # project record from brud_init
  state.json                        # init phase and last result
  judgments.json                    # brud_judge_save output
  wrap-allow-list.json              # brud_wrap translation for brud wrap
  graph/
    manifest.json                   # total, group size, per-group read/skipped status
    groups.json                     # the sliced compressed graph
  cache/
    graphify-out/graph.json         # Graphify's raw graph
  logs/
```

`brud wrap` also writes `brud.config.json`, `brud.mcp.json`, and the `brudos/` output tree in the project root.

`.brudos/` is separate from `.brud/` (the kernel and daemon runtime directory). The agent never creates or touches `.brud/`.
