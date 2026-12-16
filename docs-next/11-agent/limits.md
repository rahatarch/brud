---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/brud-init.ts
---

# Limits

- **Twelve tools.** `brud_init`, `brud_analyze`, `brud_graph_read`, `brud_judge_save`, `brud_wrap`, `brud_list_exposed`, `brud_inspect`, `brud_check`, `brud_doctor`, `brud_call`, `brud_connect`, and `brud_verify`. There is no daemon download or skill installation yet.
- **`brud_inspect`, `brud_check`, `brud_doctor`, and `brud_verify` need a kernel.** The CLI boots the composition in a scratch kernel, so the project must have `@brud/kernel` installed and a valid `brud.config.json`. The agent does not boot anything itself and writes nothing beyond the CLI's scratch folders. `brud_verify` runs `brud check` and `brud doctor` sequentially, so it boots the scratch kernel twice.
- **`brud_call` delegates kernel state to the CLI.** The agent passes the document and flags through to `brud call`; the CLI's kernel state defaults to `.brud/state` beside the composition unless the caller supplies `state`. The agent never reads or edits `.brud/`.
- **`brud_connect` writes the client config the CLI selects.** Pass `configFile` (and `home`) to keep the write in a known location; without it the CLI's default paths (or `global: true`) can write the user's real AI client config. The CLI writes the entry and a timestamped `.bak` backup.
- **Post-wrap inspection can fail.** A real run showed `brud wrap` emitting TypeScript syntax inside a generated `.mjs` participant (a CLI-side issue), so a composition that references it cannot boot under plain Node and `brud_inspect` reports `INSPECT_FAILED`. Inspect the pre-wrap composition, or build/translate the generated participants first.
- **Graphify is provisioned.** `brud_analyze` installs `graphifyy` through pipx or uv when `graphify` is not on `PATH`. If the install succeeds but `PATH` still misses it, the agent resolves the binary from known install directories (`PIPX_BIN_DIR`, `UV_TOOL_BIN_DIR`, `XDG_BIN_HOME`, `~/.local/bin`, `~/.cargo/bin`, pipx venvs, uv tools) and uses that absolute path. If it cannot be found, it returns `GRAPHIFY_UNAVAILABLE` listing the attempts and every path searched. The agent never writes `.brud/`; graph output goes to `.brudos/cache/`.
- **npm only.** No pnpm, yarn, bun, or cargo. `packageManager` accepts only `npm`.
- **No Rust guest.** `language` is `as`, `js`, or `ts`. Rust scaffolding is out of scope.
- **No prompts.** The agent always passes an explicit `--install` or `--no-install` to `brud init`.
- **No automatic completion.** Without an installed kernel the project stops at `needsFinish: true`; the caller must run `npm install` and `brud init --finish`.
- **State is local and minimal.** `.brudos/` records the project; it is not a database and holds no secrets.
