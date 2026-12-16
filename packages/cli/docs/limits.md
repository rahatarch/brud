---
package: "@brud/cli"
version: "0.1.0"
status: stable
source: src/main.ts
---

# Limits

Explicit boundaries and non-goals for the Brud CLI.

## Scope: Local Developer CLI Only

`brud` is a **local developer tool**. It runs on your machine, in your terminal, or in your CI pipeline. It is not:

- A server or daemon (it starts the daemon in-process with `--daemon`, but the daemon is `@brud/daemon`, not the CLI)
- A remote management tool
- A deployment or orchestration tool
- A package registry or index

## Peer Dependency Requirements for Execution Commands

The following commands **require** `@brud/kernel` and `@brud/sdk` installed in the project (peer dependencies):

- `brud check`
- `brud run`
- `brud call`
- `brud kinds`
- `brud inspect`
- `brud add`
- `brud pack`
- `brud seal`
- `brud mcp` (when not using `--url` relay mode)

`@brud/daemon` is additionally required for:
- `brud run --daemon`
- `brud call --daemon`
- `brud mcp` (stdio bridge mode, which connects to the daemon)

The CLI **loads these packages from your project**, never from a private copy. This ensures the CLI always reports on the exact versions your project uses.

**Consequence**: You cannot run `brud check` in a folder without a `package.json` that has `@brud/kernel` and `@brud/sdk` installed. Use `brud init` to create a project first.

## Read-Only Commands Write Only to Scratch Folders

`doctor`, `check`, `kinds`, `inspect` (and `add --dry-run`) never modify your project files. They create temporary scratch directories (under `$TMPDIR/brud-cli-*`) for booting kernels and analyzing compositions, and clean them up on exit.

## No Back Doors Into Kernel or Daemon

The CLI uses **only public APIs** of `@brud/kernel`, `@brud/sdk`, and `@brud/daemon`. It has no privileged access, no internal imports, and no special permissions. Any builder could write their own tool using the same public packages.

## Never Marks an Installed Package Official

The CLI **never** sets `"official": true` for a participant it installs from a package.

- `brud add --write` adds a **not-official** entry **only** for caged packages that do not require official.
- For packages that require official, `brud add` prints the exact line to add; the builder decides.
- `brud doctor` and `brud check` print the exact line when a participant needs official.

**Rationale**: Official status grants full kernel trust, and trusting third-party code is a human decision, not a tool decision.

`brud wrap` is the one exception, and it is not trusting third-party code: it declares the **project's own source** official, the same way `brud init` declares a project's own participant. The kernel runs native modules only when they are declared official, so a generated participant that wraps the operator's own code is listed that way. This is why wrap writes a composition and never edits an installed package's entry.

## Daemon Isolation

- `brud run --daemon` starts the daemon **inside the CLI process**. A separate `brud` process **cannot attach** to it.
- The daemon admits only its spawning host (via token file and handshake).
- Token contents are **never printed** (only paths).

## `brud pack` Is Experimental

`brud pack` builds caged participant packages. It is marked experimental because:

- The AssemblyScript guest library (`assembly/brud.ts`) handles the memory convention with raw JSON text.
- A package that declares `requires` (must run official) **cannot** be a caged module; `pack` refuses it with `PACK_REQUIRES_OFFICIAL`.
- The kernel enforces fuel, memory, and response-size limits; `--verify` does not try to break them.
- The QuickJS runtime is a prebuilt, digest-pinned file in the CLI package. `pack` refuses it if the digest does not match.

## Windsurf Support Not Verified

`brud connect windsurf` is implemented but **not yet verified**. Treat as experimental.

## No `brud trust` Command

`brud trust` (print the config line and content hash for a package) is **planned but not implemented**.

## `brud wrap` Is Stable, With Documented Boundaries

`brud wrap <target-path>` reads a TypeScript/JavaScript tree without modifying it and writes mirrored BrudOS participants plus a composition. It is **stable**, with these boundaries:

- **The host is never rewritten.** Generated files go under `--out`; host source is only read.
- **Static discovery only.** Wrap wraps exported functions, arrow and function expressions, public class methods, named export lists, and CommonJS exports. Dynamic forms (computed keys, spreads, `export *`, `Object.assign(exports, …)`) are recorded as diagnostics, never guessed. Cross-unit re-exports are not followed.
- **Names starting with `_` or tagged `@internal`/`@private` are skipped** and recorded.
- **Unresolved imported types become an opaque object schema** (`additionalProperties: true`), not a fabricated restrictive one.
- **Profiles come from structure or configuration, never from names.** An Express `(req, res)` / `(req, res, next)` or Fastify `(request, reply)` pair selects the web profile; a lone `req` or `request` argument stays direct; ambiguous request/response shapes are reported with `WRAP_AMBIGUOUS_WEB_CONTRACT`.
- **Generated participants are declared `official: true`** in the composition, like a project's own `brud init` participant, because the kernel runs native modules only when they are declared official. They wrap the operator's own source, not a third-party package.
- **The generated `--out` tree is a stable mirror of runnable JavaScript.** Wrap writes a fresh generation to a staging directory and swaps it into place, so the relative imports stay valid and a failed run leaves the previous output. `.ts` sources compile to `.participant.js`; `.js`, `.mjs`, and `.cjs` sources keep their extension, and the generated files boot under plain Node.
- **Cache and MCP files are local.** The cache lives under `.brud/wrap-cache/`, and `brud.mcp.json` is written only when `--mcp` is given.
- **Requires `@brud/kernel` and `@brud/sdk`** in the project to write a bootable composition; without them the composition lists only the generated participants.

## No Remote or Cloud Operations

- All operations are local.
- MCP HTTP (`serveMcpHttp`, `brud mcp --url`, `brud connect --url`) binds strictly to `127.0.0.1`.
- No OAuth, no remote MCP, no cloud synchronization.

## No Resources or Prompts in MCP

`@brud/mcp` (used by `brud mcp` and `brud connect`) exposes **tools only**. MCP resources and prompts are not supported in v1.

## One Operation Per MCP Call

Every MCP tool call routes a **single BrudOS operation** (`maxOperations: 1`). Batch calls are not supported.

## Cage Limits Enforced by Kernel

Caged participants (built with `brud pack`) are subject to kernel-enforced limits:

- **Fuel**: Instruction budget (JavaScript: ~2,000 per simple loop step; AssemblyScript: ~22)
- **Memory**: `maxMemoryBytes` (default 16 MiB for JavaScript guests)
- **Response size**: Kernel-enforced cap
- **Deadline**: `deadlineMs` optional wall-time limit

`brud pack --verify` boots the package in a scratch kernel but does **not** stress-test these limits.

## No Node.js in the Cage

JavaScript/TypeScript guests run in a QuickJS interpreter inside the WASM cage. **No Node.js built-ins** (`fs`, `path`, `crypto`, `process`, `console`, `setTimeout`, network, files, clock) are available. Importing a Node built-in fails the build with `PACK_COMPILE_FAILED`.

## Bundle Size Limit

JavaScript/TypeScript guests are bundled with esbuild. The bundled script **may be up to 256 KiB**. Larger bundles fail the build.

## Types Removed, Not Checked

TypeScript guests: types are stripped by esbuild, not type-checked. Run `tsc --noEmit` separately for type safety.

## Handler Synchronous

Guest handlers are **synchronous**. Async handlers are not supported in the cage.

## No Automatic Migration

When the kernel or CLI changes, there is no automatic migration of `brud.config.json`, `brud.mcp.json`, or participant manifests. Breaking changes are documented in release notes; builders update manually.

## Windows Stdio Limitations

On Windows, `brud connect` resolves the stdio command to:
1. Local `node_modules/.bin/brud.cmd` (if exists and not ephemeral)
2. `node` + resolved `cli.js`
3. `npx -y @brud/cli@<version>` fallback

The `.cmd` wrapper is required for stdio MCP servers on Windows. `npx` fallback works but adds startup latency.

## No Interactive Prompts in CI / Non-TTY

When stdin is not a TTY (pipes, CI, `--json`):
- `brud init` installs dependencies automatically (project) or skips (guest).
- No interactive prompts appear.
- Output is JSON when `--json` is given.

## Single Composition Per Invocation

Each command operates on **one composition** (`brud.config.json` by default, or `--config`). Multi-composition workflows require separate invocations.

## No State Persistence Across Invocations

The CLI maintains no persistent state. The daemon (when started with `--daemon`) maintains state in its home directory, but the CLI itself is stateless.

## Version Lockstep

`@brud/cli`, `@brud/kernel`, `@brud/sdk`, `@brud/daemon`, `@brud/mcp`, `@brud/protocol` are released in lockstep. Mixing versions across the boundary is not supported (peer dependency ranges enforce this).
