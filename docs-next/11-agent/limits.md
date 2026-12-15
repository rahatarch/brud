---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/brud-init.ts
---

# Limits

- **Seven tools.** `brud_init`, `brud_analyze`, `brud_graph_read`, `brud_judge_save`, `brud_wrap`, `brud_list_exposed`, and `brud_inspect`. There is no daemon download, client registration, or skill installation yet.
- **`brud_inspect` needs a kernel.** The CLI boots the composition in a scratch kernel, so the project must have `@brud/kernel` installed and a valid `brud.config.json`. The agent does not boot anything itself and writes nothing.
- **Post-wrap inspection can fail.** A real run showed `brud wrap` emitting TypeScript syntax inside a generated `.mjs` participant (a CLI-side issue), so a composition that references it cannot boot under plain Node and `brud_inspect` reports `INSPECT_FAILED`. Inspect the pre-wrap composition, or build/translate the generated participants first.
- **Graphify is provisioned.** `brud_analyze` installs `graphifyy` through pipx or uv when `graphify` is not on `PATH`. If the install succeeds but `PATH` still misses it, the agent resolves the binary from known install directories (`PIPX_BIN_DIR`, `UV_TOOL_BIN_DIR`, `XDG_BIN_HOME`, `~/.local/bin`, `~/.cargo/bin`, pipx venvs, uv tools) and uses that absolute path. If it cannot be found, it returns `GRAPHIFY_UNAVAILABLE` listing the attempts and every path searched. The agent never writes `.brud/`; graph output goes to `.brudos/cache/`.
- **npm only.** No pnpm, yarn, bun, or cargo. `packageManager` accepts only `npm`.
- **No Rust guest.** `language` is `as`, `js`, or `ts`. Rust scaffolding is out of scope.
- **No prompts.** The agent always passes an explicit `--install` or `--no-install` to `brud init`.
- **No automatic completion.** Without an installed kernel the project stops at `needsFinish: true`; the caller must run `npm install` and `brud init --finish`.
- **State is local and minimal.** `.brudos/` records the project; it is not a database and holds no secrets.
