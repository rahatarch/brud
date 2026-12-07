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

## Never Marks Participants Official

The CLI **never** sets `"official": true` in `brud.config.json`.

- `brud add --write` adds a **not-official** entry **only** for caged packages that do not require official.
- For packages that require official, `brud add` prints the exact line to add; the builder decides.
- `brud doctor` and `brud check` print the exact line when a participant needs official.

**Rationale**: Official status grants full kernel trust. It is a human decision, not a tool decision.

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

## `brud wrap` Is Planned

`brud wrap` — the interface exposure compiler — is **planned but not implemented** as a subcommand.

The foundation now in `packages/cli/src/commands/wrap/` provides the Normalized Interface Representation (NIR) contracts, the topology mapper, the AST extraction engine, the operational profile classifier, and the mirrored participant emitter:

- The NIR types record, per source unit, its relative path, format family, exported operation signatures, skipped operations, parse status, and diagnostics.
- The topology mapper `mirrorPath` maps a unit path to its mirrored adapter path under the same directory, preserving `.ts`, `.js`, `.mjs`, and `.cjs` and refusing stem collisions (`WRAP_COLLISION_STEM`), case-folding collisions (`WRAP_COLLISION_CASE`), and path escapes (`WRAP_PATH_ESCAPE`).
- The AST extraction engine `scanUnit` parses a unit with the official TypeScript parser (`typescript`) and discovers its exported interfaces: functions, arrow and function expressions, public class methods, named export lists, and CommonJS exports. It preserves `required`, `optional`, `defaulted`, and `variadic` bindings, maps local types to JSON Schema draft-07, maps unresolved imported types to a permissive opaque object schema, unifies compatible overloads, and records dynamic or cross-unit exports with diagnostics.
- The profile classifier `applyProfiles` gives every operation exactly one profile and records the evidence: **D** (direct) by default, **W** (web context) for an Express `(req, res)` / `(req, res, next)` or Fastify `(request, reply)` pair, and **L** (lifecycle guarded) only through explicit configuration or a declared setup hook. A lone `req` or `request` argument is never treated as a web handler; an ambiguous request/response shape is reported with `WRAP_AMBIGUOUS_WEB_CONTRACT` and classified direct.
- The emitter `emitParticipant` writes one participant source file per unit in the unit's native extension. It imports the host unit through a relative path, declares the participant with `defineParticipant` and a version 2 policy, projects each operation's input schema into a kind, and dispatches by profile: direct operations call the host export, web operations run through an in-memory `callController` request/reply shim with `status`, `json` and `send`, and lifecycle operations call an `ensureInit` guard first. `composeManifest` produces the composition configuration that registers every generated participant.
- The cache and publisher `compileAndPublish` reuse unchanged units and publish atomically. A unit key hashes the normalized path, the content digest, and a compiler fingerprint, so identical content at different paths is not shared. A cached artifact is reused only when its stored bytes match the recorded digest; corrupted bytes are recompiled. A forced run ignores cache reads. Results are staged in an isolated directory, validated (each planned artifact present, the composition manifest reconciles), then promoted by replacing an active pointer in one rename; a failure leaves the previous generation untouched. Deleted units are dropped from the new generation and its manifest.

The publisher writes generations and their cache under a caller-supplied root, but nothing calls it yet because there is no `brud wrap` subcommand. `typescript` is a runtime dependency of the extraction engine, so `@brud/cli` now installs it.

There is **no `brud wrap` subcommand** yet: the CLI does not yet invoke the compiler. Running `brud wrap` reports an unknown command.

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
