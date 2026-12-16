---
group: agent
component: agent
type: Added
bump: minor
issue: 206
pr: 207
breaking: false
---

Added `brud-agent setup`: an interactive (or `--client <name>`) command that registers the Brud Agent stdio server in a selected AI client's MCP config, backing up any existing config and printing a summary.

### Changelog

Added `packages/agent/src/setup.ts` with `runSetup`, `formatSetupSummary`, `resolveClientConfigPath`, `normalizeSetupClient`, `resolveAgentLaunch`, and the eleven client presets copied from `@brud/cli` (never imported): `claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh`, `deepseek` (alias of `dsh`), and `cline`. Also copied the CLI's `hermesYaml.ts` and `dshYaml.ts` merge helpers into `packages/agent`. Setup prompts with a numbered/name client list when `--client` is absent, resolves the preset config path (or uses `--config-file`), preserves existing entries, and writes a `brud-agent` stdio entry with Kilo's local command-array form, Zed's `env`, Cline's `env`/`disabled`/`autoApprove`, and the Hermes/DSH YAML shapes. The launch command mirrors the CLI's stdio fallback: a locally resolvable agent (project `node_modules/.bin/brud-agent` or an installed `@brud/agent` entrypoint) is written directly, otherwise (including npx/tmp runs) setup writes an `npx -y @brud/agent@` entry pinned to the package version; setup never runs npx itself. Existing configs are backed up to a timestamped `.bak` file before writing; a re-run with the entry already present reports it and writes nothing. The summary names the client, config path, written entry, backup path when present, and ends with "Ready — open your AI client and prompt it." Wired `setup` into `packages/agent/src/cli.ts` (other invocations still start the MCP stdio server), exported the setup API and types, added tests covering every preset in local and npx cases, launch resolution, backup, idempotency, interactive selection, non-interactive flags, and invalid inputs, and documented the command.
