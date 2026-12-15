---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/brud-init.ts
---

# Limits

- **One tool.** Only `brud_init` exists. There is no daemon download, client registration, skill installation, or project inspection yet.
- **npm only.** No pnpm, yarn, bun, or cargo. `packageManager` accepts only `npm`.
- **No Rust guest.** `language` is `as`, `js`, or `ts`. Rust scaffolding is out of scope.
- **No prompts.** The agent always passes an explicit `--install` or `--no-install` to `brud init`.
- **No automatic completion.** Without an installed kernel the project stops at `needsFinish: true`; the caller must run `npm install` and `brud init --finish`.
- **State is local and minimal.** `.brudos/` records the project; it is not a database and holds no secrets.
