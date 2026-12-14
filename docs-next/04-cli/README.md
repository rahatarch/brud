---
package: "@brud/cli"
version: "0.1.0"
status: stable
source: src/main.ts
---

# `@brud/cli`

`brud` is the official developer toolchain for BrudOS. It scaffolds projects, checks compositions, runs kernels, routes Brud text, inspects kinds and participants, adds participant packages, builds caged participants, generates build seals, starts the MCP bridge, and configures AI clients for BrudOS MCP.

The central copy of these docs lives in [`docs-next/04-cli/`](../../docs-next/04-cli/README.md).

## Who It Is For

- **BrudOS Builders** creating, verifying, and running BrudOS applications.
- **AI Agents** scaffolding projects, verifying compositions, connecting clients, and routing calls programmatically.

## Primary Subcommands

| Command | Purpose |
|---|---|
| `brud doctor [config]` | Read-only check of Node.js, installed packages, WASM cage binary, hardcore services, composition, and daemon home |
| `brud init [name]` | Scaffold a project that passes `doctor` and `npm test`; `--kind` for a kind-owning participant, `--guest` for a sandboxed guest |
| `brud check [config]` | Boot the composition in a scratch state and report every problem; exit 1 on any failure |
| `brud run [config]` | Boot a kernel (or the daemon with `--daemon`), read one Brud document from stdin to end of input, and route it |
| `brud call <text>` | Boot, send one Brud document, print the route result, and exit; `--file` for file input, `-` for stdin |
| `brud kinds [config]` | List the kinds and operations the composition owns |
| `brud inspect [config]` | List participants, kinds, package exposures, requirements, and resolver capability probes |
| `brud add <package>` | Add a Brud participant package (inspected before install; `--dry-run`, `--write`, `--allow-scripts`) |
| `brud pack [dir]` | Build a caged participant package (experimental; AssemblyScript, JavaScript/TypeScript, Rust, or prebuilt `.wasm`) |
| `brud wrap <target-path>` | Generate mirrored participants and a composition from an existing codebase; `--out`, `--config`, `--mcp`, `--force`, `--dry-run` |
| `brud seal [config]` | Generate the build seal for a composition (builder runs once per release) |
| `brud mcp` | Start the `@brud/mcp` stdio bridge for AI clients; `--url` for stdio-to-HTTP relay, `--rotate-token` for token rotation |
| `brud connect <client>` | Configure an AI client (claude, claude-code, cursor, windsurf, antigravity, kilo, hermes, zed, dsh, cline) for BrudOS MCP; `--global`, `--force`, `--home`, `--url`, `--token-file`, `--name` |

## Global Options

- `--json` — Machine-readable output
- `--home <dir>` — Daemon home (default: `$BRUD_DAEMON_HOME` or `~/.brud`)
- `--no-color` — Plain output
- `--help` — Show help (also `brud <command> --help`)
- `--version` — Show the version

## Exit Codes

- `0` — Success
- `1` — A problem was found or the command failed
- `2` — The command line was wrong (usage error)

## What It Cannot Do Yet

- It never marks an installed participant package `official` and never edits `official` flags or pins; `brud wrap` lists the project's own generated participants as official, the same way `brud init` does.
- Read-only commands (`doctor`, `check`, `inspect`, `kinds`) write only inside throw-away scratch folders.
- `run` and `call --daemon` use the daemon's own token files and handshake; a separate `brud` process cannot attach to a daemon started by another process.
- `brud pack` is experimental and may change.
- Windsurf support in `brud connect` is not yet verified.
