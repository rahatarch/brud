---
package: "@brud/cli"
version: "0.1.0"
status: stable
source: src/main.ts
---

# Usage

Practical workflows for the Brud CLI. Every command runs as written; its output is copied from a real run.

## Diagnostics: `brud doctor`

Check the machine, installed packages, WASM cage binary, hardcore services, composition, and daemon home.

```bash
brud doctor
```

```text
brud 0.1.0
Node.js v22.12.0 (needs >=22)          pass
@brud/kernel 0.1.1 found at …           pass
@brud/sdk 0.1.1 matches the installed kernel   pass
@brud/daemon 0.1.1 matches the installed kernel   pass
A WASM cage binary exists for linux-x64 pass
Every hardcore service verifies …       pass
Composition at brud.config.json         pass
  └─ kinds: note                       pass
  └─ services: 3                       pass
Daemon home ~/.brud exists              pass
Token files are owner-only              pass
```

Exit 0 = all pass. Exit 1 = at least one `fail`. Exit 2 = usage error.

```bash
brud doctor --home /custom/daemon/home
brud doctor --json   # machine-readable findings
```

## Scaffolding: `brud init`

Create a project that passes `doctor` and `npm test` on first run.

```bash
brud init my-notes
```

```
Created my-notes in my-notes:
  .editorconfig
  .gitignore
  .nvmrc
  README.md
  brud.config.json
  config/daemon.json
  docs/
  package.json
  src/participants/my-notes/
  test/participants/

Next:
  cd my-notes
  npm test
  npm run doctor
  npm run check
  npm start
```

### Kind-owning participant (routes Brud text)

```bash
brud init my-notes --kind
```

Adds `examples/notes.brud` and a participant that owns the `note` kind.

### Guest project (sandboxed WASM participant)

```bash
brud init guest-demo --guest --lang ts   # or --lang js, --lang rust, --lang as
```

### Install control

- Interactive terminal: asks whether to `npm install` (project = yes, guest = no).
- `--install` — answer yes without asking.
- `--no-install` — answer no; creates project without `brud.config.json` (needs kernel to list services).
- After `--no-install`: run `npm install` then `brud init --finish` to write `brud.config.json`.

```bash
brud init my-app --no-install
cd my-app
npm install
brud init --finish
npm test
```

### CI / non-interactive

With stdin not a TTY (pipe, CI, `--json`): project installs automatically, guest does not.

## Static & Scratch-State Composition Verification: `brud check`

Boot the composition in a scratch state and report every problem.

```bash
brud check
```

```text
brud check brud.config.json
kinds: note
participants: 3
  └─ my-notes (official)
  └─ @brud/kernel (official)
  └─ @brud/sdk (official)

All checks passed.
```

Exit 1 on any failure (missing package, version mismatch, kind collision, unmet requirement, cage binary missing, etc.).

```bash
brud check --option key=value   # repeatable boot options
brud check ./config/alt.json    # explicit config path
brud check --json               # machine-readable findings
```

## AI Client Connection: `brud connect`

Configure a supported AI client for BrudOS MCP.

```bash
brud connect claude
brud connect claude-code
brud connect cursor
brud connect windsurf
brud connect antigravity
brud connect kilo
brud connect hermes
brud connect zed
brud connect dsh
brud connect cline
```

### Global vs Project Config

```bash
brud connect claude --global     # writes to global config (e.g., ~/Library/Application Support/Claude/claude_desktop_config.json)
brud connect claude              # writes to project config (./.mcp.json for claude-code, or project-local for others)
```

### Force Overwrite Conflicts

```bash
brud connect cursor --force
```

Creates a timestamped `.bak` backup first, then overwrites the conflicting MCP server entry.

### HTTP Mode (daemon-backed)

```bash
brud connect claude-code --url http://127.0.0.1:3456/mcp --token-file ~/.brud/mcp-http.token
```

Writes an HTTP MCP server entry; set `BRUD_MCP_TOKEN` from the token file in your shell or client environment.

### Custom Server Name

```bash
brud connect claude --name my-brud-app
```

### Explicit Daemon Home / Config

```bash
brud connect zed --home /custom/daemon/home --config ./brud.mcp.json
```

### JSON Output

```bash
brud connect kilo --json
```

```json
{
  "ok": true,
  "client": "kilo",
  "mode": "stdio",
  "serverName": "brud",
  "configPath": "/home/user/.config/kilo/kilo.json",
  "backupPath": "/home/user/.config/kilo/kilo.json.2025-01-15T12-30-00.000Z.bak"
}
```

## Starting MCP Bridge: `brud mcp`

### Stdio Bridge (for AI clients via stdio)

```bash
brud mcp
brud mcp --config ./brud.mcp.json --home ~/.brud --client claude-code
```

Runs until stdin closes or SIGINT/SIGTERM.

### Stdio-to-HTTP Relay (for Claude Desktop)

```bash
brud mcp --url http://127.0.0.1:3456/mcp --home ~/.brud --token-file ~/.brud/mcp-http.token
```

Forwards stdio JSON-RPC to a running `serveMcpHttp` endpoint.

### Rotate Bearer Token

```bash
brud mcp --rotate-token --token-file ~/.brud/mcp-http.token
```

```text
Rotated MCP HTTP bearer token at /home/user/.brud/mcp-http.token. Re-run `brud connect` to update client configs.
```

## Listing Kinds & Operations: `brud kinds`

```bash
brud kinds
```

```text
Kinds:
  note  [create, read, update, delete]
```

## Inspecting Participants: `brud inspect`

```bash
brud inspect
```

```text
Participants:
  my-notes  (ui)
  @brud/kernel  (platform)
  @brud/sdk  (platform)

Kinds:
  note - A note kind  [create, read, update, delete]

Package my-notes (official)
  note  needs: notes.write  resolves: none=no policy=yes
```

### With Capability Probe

```bash
brud inspect --cap notes.write
```

```text
Package my-notes (official)
  note  needs: notes.write  resolves: none=no policy=yes given=yes
```

### JSON Output

```bash
brud inspect --json
```

## Running & Calling: `brud run` / `brud call`

### Run (one document on stdin)

```bash
brud run
```

```text
brud run brud.config.json
kinds: note
send one Brud document on stdin, then end input (Ctrl+D); Ctrl+C to stop
```

Type one Brud document, end input with Ctrl+D, and get the JSON route result. Each invocation routes one document; run the command again for another.

### Single Call

```bash
brud call '[BRUD]
[CALL note create]
{ "title": "First note", "body": "Hello" }
[END]
[/BRUD]'
```

```json
{
  "status": "success",
  "result": { "id": "1", "title": "First note", "body": "Hello" }
}
```

### Call from File / Stdin

```bash
brud call --file examples/notes.brud
brud call - < examples/notes.brud
```

### Daemon-Backed

```bash
brud run --daemon --tier ai
brud call --daemon --tier ui '[BRUD]...[/BRUD]'
```

### Host Capabilities

```bash
brud call --cap notes.write '[BRUD]...[/BRUD]'
```

## Adding Packages: `brud add`

```bash
brud add @brud/db@0.1.0
brud add ./local-package.tgz
brud add ./local-folder
```

### Dry Run (inspect only)

```bash
brud add @brud/db --dry-run
```

### Write Composition Entry (caged, not-official only)

```bash
brud add @brud/db --write
```

### Allow Install Scripts

```bash
brud add @brud/db --allow-scripts
```

## Building Caged Participants: `brud pack` (Experimental)

```bash
cd guest-demo
brud pack --verify
```

```text
Wrote dist/participant.wasm (sha256 abc123…)
Wrote dist/brud.participant.json
```

## Wrapping an Existing Codebase: `brud wrap`

Point `brud wrap` at a TypeScript/JavaScript source directory and it writes mirrored BrudOS participants plus a composition, without editing your code.

```bash
brud wrap ./src
```

```text
Wrapped 12 unit(s) from /path/to/project/src
  cache: 0 hit(s), 12 compiled, 0 omitted
  profiles: 9 direct, 3 web, 0 lifecycle
  output: brudos
  composition: brud.config.json
  pruned 0 orphan(s)
  184 ms
```

Each source unit becomes one participant under `./brudos/generations/<id>/`, in the same relative path, emitted as runnable JavaScript. A `.js`, `.mjs`, or `.cjs` source keeps its extension, and a `.ts` source compiles to a `.participant.js` file, so a reader who knows where a function lives in the project knows where it lives in the surface and the generated participant runs under plain Node without a TypeScript loader. The active generation is named by the `./brudos/current` pointer; a re-run publishes a new generation and retires older ones. A direct function becomes a callable operation, an Express or Fastify controller is wrapped with a request/reply shim, and a lifecycle operation runs behind an initialization guard. Projects wrapped by an older version keep their flat `./brudos/src` files; remove the old `brudos/` directory once before re-wrapping for a clean tree.

### Write the MCP Config Too

```bash
brud wrap ./src --mcp
```

This also writes `brud.mcp.json` with safe risk defaults: read-like operations are `allow`, mutations and web controllers are `ask`, and delete/remove operations are `block`.

```json
{
  "risk": {
    "invoice.listOpen": "allow",
    "invoice.create": "ask",
    "invoice.delete": "block"
  },
  "defaultRisk": "ask"
}
```

### Reconcile the Composition

`--config` names the composition to create or reconcile (default `brud.config.json`). The kernel's hardcore modules are listed first, then one entry per generated participant. A source unit you delete is pruned from the next composition and its generated file is removed.

### Preview and Rebuild

```bash
brud wrap ./src --dry-run   # report what would be written, change nothing
brud wrap ./src --force     # ignore the cache and recompile every unit
```

Re-running after no changes reports all cache hits and finishes in a few milliseconds.



```bash
brud seal --out ./brud.seal.json
```

```text
Wrote ./brud.seal.json
Digest: abc123def456…

Pass the seal to the kernel in the built product, with this digest:
  bootKernel(config, { seal: { path: '<the seal file>', digest: 'abc123def456…' } })
Keep the digest in the product, not next to the config.
```
