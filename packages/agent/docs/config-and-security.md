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
- The selected AI client's MCP config and a timestamped `.bak` backup, written by `brud-agent setup` when it registers the `brud-agent` server entry. Setup writes a locally resolved `brud-agent` launch when available, or an `npx -y @brud/agent@<version>` fallback entry; it does not run `npx` itself.

`brud_list_exposed` writes nothing; it only reads `brud.mcp.json` and `brud.config.json`.

`brud_inspect` writes nothing. It spawns `brud inspect <brud.config.json> --json`, which boots the composition in the CLI's own scratch kernel; the agent does not read or write `.brud/`.

`brud_check`, `brud_doctor`, and `brud_verify` write nothing beyond the CLI's throw-away scratch folders.

`brud_call` delegates to `brud call`, whose kernel state defaults to `.brud/state` beside the composition unless the caller supplies `state`. The agent's own code never reads or writes `.brud/`.

`brud_connect` delegates to `brud connect`, which writes the selected AI client's MCP config file and a timestamped `.bak` backup when the file already exists. Pass `configFile` (and `home`) to keep that write in a known location; `global: true` or the CLI's default client paths can write the user's real client config.

## What the agent never touches

- `.brud/` — the kernel and daemon runtime directory (state, identity, tokens, history). The agent's own code never creates, reads, or changes it. `brud_call` delegates to the CLI, whose kernel state defaults to `.brud/state` beside the composition unless `state` is supplied.
- Existing files it did not create. A non-empty directory that is not a project made by `brud init` is refused with `PROJECT_NOT_EMPTY`.

## Network and processes

- `install` defaults to `false`. Nothing reaches the network unless the caller sets `install: true`, which runs `npm install`.
- The tool spawns the Brud CLI with the project directory as its cwd. It does not spawn a daemon, a shell, or a package manager other than npm.
- `brud_analyze` spawns `graphify` and passes `--out <project>/.brudos/cache`, so Graphify's output stays inside the agent's state. When `graphify` is missing, it runs `pipx install graphifyy` or `uv tool install graphifyy` first, then re-checks. It never writes `.brud/`.
- `brud_judge_save` hashes each judgment's file (SHA-256) and refuses paths that escape the project.

## Injection surface

`path` becomes a child-process cwd, and the participant name is derived from its base name. The name is normalized to `[a-z0-9-]`. `brud_call` passes the document as one positional argument (or `--file`) and only confirmed CLI flags; `brud_connect` restricts `client` to the fixed preset enum and only forwards confirmed flags. The tools do not accept arbitrary extra CLI arguments. `brud-agent setup` accepts only `--client`, `--config-file`, and `--global`; `--client` is restricted to the preset list, and `configFile` is the only way to choose an arbitrary config path.
