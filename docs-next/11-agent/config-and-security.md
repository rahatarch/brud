---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/brud-init.ts
---

# Configuration and security

## What the agent writes

- The project files created by `brud init`.
- `.brudos/` inside the project: `manifest.json`, `state.json`, `logs/`, `cache/`.
- `.brudos/graph/` from `brud_analyze`: `groups.json` and `manifest.json`.
- `.brudos/judgments.json` from `brud_judge_save`.
- `.brudos/wrap-allow-list.json` from `brud_wrap`.
- `brud.config.json`, `brud.mcp.json`, and the `brudos/` output tree, written by `brud wrap` when `brud_wrap` runs it.
- One line, `.brudos/`, in the project's `.gitignore`.

`brud_list_exposed` writes nothing; it only reads `brud.mcp.json` and `brud.config.json`.

`brud_inspect` writes nothing. It spawns `brud inspect <brud.config.json> --json`, which boots the composition in the CLI's own scratch kernel; the agent does not read or write `.brud/`.

## What the agent never touches

- `.brud/` — the kernel and daemon runtime directory (state, identity, tokens, history). The agent does not create, read, or change it.
- Existing files it did not create. A non-empty directory that is not a project made by `brud init` is refused with `PROJECT_NOT_EMPTY`.

## Network and processes

- `install` defaults to `false`. Nothing reaches the network unless the caller sets `install: true`, which runs `npm install`.
- The tool spawns the Brud CLI with the project directory as its cwd. It does not spawn a daemon, a shell, or a package manager other than npm.
- `brud_analyze` spawns `graphify` and passes `--out <project>/.brudos/cache`, so Graphify's output stays inside the agent's state. When `graphify` is missing, it runs `pipx install graphifyy` or `uv tool install graphifyy` first, then re-checks. It never writes `.brud/`.
- `brud_judge_save` hashes each judgment's file (SHA-256) and refuses paths that escape the project.

## Injection surface

`path` becomes a child-process cwd, and the participant name is derived from its base name. The name is normalized to `[a-z0-9-]`. The tool does not accept free-form CLI arguments; it builds the `brud init` argv from booleans and a fixed language enum.
