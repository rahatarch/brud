---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/understand.ts
---

# Reference

## MCP server

`brud-agent` serves MCP over stdio (newline-delimited JSON-RPC 2.0). It advertises `tools/listChanged: false` and seven tools: `brud_init`, `brud_analyze`, `brud_graph_read`, `brud_judge_save`, `brud_wrap`, `brud_list_exposed`, `brud_inspect`.

Supported methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`. Unknown methods return JSON-RPC `-32601`; malformed JSON returns `-32700`.

## Tool `brud_init`

| Field | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `path` | string | yes | — | Project directory to initialize. Relative paths resolve against the agent process cwd. |
| `kind` | boolean | no | `false` | Scaffold a participant that owns a kind (`brud init --kind`). |
| `guest` | boolean | no | `false` | Scaffold a caged guest participant (`brud init --guest`). |
| `language` | `as` \| `js` \| `ts` | no | `as` for guests | Guest language. Rejected without `guest`. |
| `install` | boolean | no | `false` | Run `npm install`. The tool always passes an explicit `--install` or `--no-install` to the CLI. |
| `packageManager` | `npm` | no | `npm` | Any other value is refused. |

`kind` and `guest` are mutually exclusive. Rust is not supported.

Result: `{ ok, alreadyInitialized, projectPath, name, kind, guest, language, packageManager, install, configWritten, needsFinish, files, phase, stateDir, createdAt, error? }`.

## Tool `brud_analyze`

| Field | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `path` | string | yes | — | Project directory to analyze. |
| `groupSize` | integer | no | `500` | Nodes per group. Must be positive. |
| `refresh` | boolean | no | `false` | Rebuild the graph even when a cached one exists. |

Graphify is invoked as `<graphify> extract <path> --code-only --no-viz --out <path>/.brudos/cache`, so the raw graph lands at `<path>/.brudos/cache/graphify-out/graph.json`. If `graphify` is not on `PATH`, the agent runs `pipx install graphifyy`, then `uv tool install graphifyy`, and re-checks. If the installed binary is still not on `PATH`, it searches `PIPX_BIN_DIR`, `UV_TOOL_BIN_DIR`, `XDG_BIN_HOME`, `~/.local/bin`, `~/.cargo/bin`, `~/.local/pipx/venvs/graphifyy/bin`, and `~/.local/share/uv/tools/graphifyy/bin` (Windows uses `Scripts`), then uses the first runnable absolute path for the extract. If it cannot be found, it returns `GRAPHIFY_UNAVAILABLE` with the attempts and every path searched. It never writes `.brud/`. If a cached graph exists, it is reused unless `refresh` is true.

The graph is compressed to nodes `{ label, file, degree }` and edges `{ from, to, relation }`. Nodes are sorted by label then file; edges by from, to, relation. Metadata (`_origin`, `_ts_fields`, `norm_label`, community, confidence) is dropped.

Result: `{ ok, target, graphPath, totalNodes, totalEdges, totalGroups, groupSize, groupsPath, manifestPath, graphify?, error? }`. `graphify` is `{ installedNow, command, version, path }`, where `path` is `graphify` when it was on `PATH`, an absolute path when resolved from a known install directory, or `null` when a cached graph was reused. The total is fixed at slice time.

## Tool `brud_graph_read`

| Field | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `path` | string | yes | — | The project directory that was analyzed. |
| `group` | integer | yes | — | The group serial to read. |
| `skip` | boolean | no | `false` | Mark the group skipped instead of reading it. |

A read returns the group's nodes and the edges touching those nodes, and marks the group `read`. A skip returns no nodes or edges and marks the group `skipped`. Both satisfy the `brud_judge_save` gate.

Result: `{ ok, group, status: 'read'|'skipped', totalGroups, skipped, nodes, edges, manifestPath, error? }`.

Out of range: `{ ok: false, error: { code: 'GROUP_OUT_OF_RANGE', message: 'Group N out of range. Valid groups: 1..T.' } }`.

## Tool `brud_judge_save`

| Field | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `path` | string | yes | — | The project directory that was analyzed. |
| `judgments` | array | yes | — | Entries of `{ operation, file, decision, reason? }`. |

`decision` is `expose`, `internal`, or `skip`. The gate runs before any save: every group must be `read` or `skipped`. Otherwise nothing is saved and the error is `UNREAD_GROUPS` with a message naming the groups:

```text
Group 1 not read. Read it or confirm the skip is intentional.
Groups 1, 2, 3 not read. Read them or confirm the skip is intentional.
```

Each accepted judgment is keyed by `file` + `operation` and stored as `{ operation, file, decision, reason, hash }`, where `hash` is the SHA-256 of the file's current content. Files outside the project and unreadable files are refused with `FILE_NOT_READABLE`; unreadable entries do not stop the others.

Result: `{ ok, saved, refused: [{ operation, file, reason }], judgmentsPath, error? }`.

## Tool `brud_wrap`

| Field | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `path` | string | yes | — | The project directory that was analyzed and judged. |

Reads `.brudos/judgments.json`, keeps entries with `decision: "expose"`, and maps each to a `kind.operation` key. The kind is the file stem, lower-cased, hyphenated, then stripped of hyphens (`src/usersService.ts` → `usersservice`). Duplicates are removed and the keys sorted.

The keys are written to `.brudos/wrap-allow-list.json` as a plain JSON array (the CLI accepts an array of `kind.operation` strings), then the tool runs `brud wrap . --mcp --allow-list <file> --json` with the project as cwd. The CLI writes `brud.config.json`, `brudos/`, and `brud.mcp.json`.

No `expose` entries → `{ ok: true, noOp: true, exposedCount: 0 }` with no CLI run and no allow-list file.

Result: `{ ok, target, exposedCount, noOp, allowListPath, mcpConfigPath, cliSummary?, cliExitCode?, error? }`.

## Tool `brud_list_exposed`

| Field | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `path` | string | yes | — | The project directory to inspect. |

Read-only. Reads `brud.mcp.json` (root or nested under `mcp`) and `brud.config.json`. Reports `defaultRisk`, `expose`/`hide` policy arrays, the composition services, and one entry per risk key: `{ key, kind, operation, toolName, risk, exposed }`. A wildcard key reports `toolName: null`. `exposed` is false only for `risk: "block"`.

Result: `{ ok, target, mcpConfigPath, compositionPath, defaultRisk, expose, hide, entries, composition, error? }`.

## Tool `brud_inspect`

| Field | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `path` | string | yes | — | The project directory, or the composition file itself. |
| `capabilities` | string[] | no | — | Capabilities to probe, one `--cap` per entry. |

Resolves a directory to `<dir>/brud.config.json` (a `.json` path is used as-is), then runs `brud inspect <config> --json` with the project directory as cwd. The CLI boots the composition in a scratch kernel, so the project needs `@brud/kernel` installed. Read-only: nothing is written.

Result: `{ ok, target, configPath, participants, kinds, packages, findings?, cliExitCode?, error? }`.

- `participants`: `{ id, tier, initialized }`
- `kinds`: `{ kind, description?, operations? }`
- `packages`: `{ id?, path, official, requires, exposures }`, where each exposure is `{ name, capabilities, resolves: { none, policy, given? } }`

A missing composition returns `NO_COMPOSITION` without invoking the CLI. A CLI failure returns `INSPECT_FAILED` with the first failing finding's cause and the raw `findings`.

## State files

| Path | Written by | Contents |
|---|---|---|
| `.brudos/graph/groups.json` | `brud_analyze` | `{ schemaVersion, target, groupSize, groups: [{ serial, nodes, edges }] }` |
| `.brudos/graph/manifest.json` | `brud_analyze`, `brud_graph_read` | `{ schemaVersion, target, totalNodes, totalEdges, totalGroups, groupSize, createdAt, updatedAt, groups: [{ serial, status }] }` |
| `.brudos/judgments.json` | `brud_judge_save` | `{ schemaVersion, target, updatedAt, judgments: [{ operation, file, decision, reason, hash }] }` |
| `.brudos/wrap-allow-list.json` | `brud_wrap` | A plain JSON array of `kind.operation` keys |
| `.brudos/cache/graphify-out/graph.json` | Graphify via `brud_analyze` | The raw, compressed-at-read graph |
| `brud.mcp.json`, `brud.config.json`, `brudos/` | `brud wrap` via `brud_wrap` | The written MCP policy, composition, and generated participants |

## Error codes

| Code | Tool | Meaning |
|---|---|---|
| `UNSUPPORTED_PACKAGE_MANAGER` | init | A package manager other than npm was requested. |
| `MUTUALLY_EXCLUSIVE` | init | `kind` and `guest` were both true. |
| `LANGUAGE_REQUIRES_GUEST` | init | `language` was given without `guest`. |
| `INVALID_NAME` | init | The folder name normalizes to an empty participant name. |
| `PROJECT_NOT_EMPTY` | init | The directory has files and is not a project made by `brud init`. |
| `INIT_EXISTS` | init | The CLI refused to overwrite existing files. |
| `INIT_FAILED` | init | `brud init` exited non-zero. |
| `INIT_OUTPUT_INVALID` | init | `brud init` did not print the expected JSON. |
| `CLI_NOT_FOUND` | init | The Brud CLI could not be run. |
| `GRAPHIFY_UNAVAILABLE` | analyze | Graphify is not on `PATH`. |
| `GRAPHIFY_EXTRACT_FAILED` | analyze | Graphify failed or wrote no graph. |
| `GRAPH_INVALID`, `GRAPH_READ_FAILED` | analyze | The graph could not be parsed or read. |
| `INVALID_GROUP_SIZE` | analyze | `groupSize` is not a positive integer. |
| `NOT_ANALYZED` | read, judge | No analysis exists for the project. |
| `GROUP_OUT_OF_RANGE` | read | The group is outside `1..totalGroups`. |
| `GROUP_NOT_FOUND` | read | The group is missing from `groups.json`. |
| `UNREAD_GROUPS` | judge | At least one group is neither read nor skipped. |
| `FILE_NOT_READABLE` | judge | A judgment's file is missing, unreadable, or outside the project. |
| `INVALID_DECISION` | judge | The decision is not `expose`, `internal`, or `skip`. |
| `OPERATION_AND_FILE_REQUIRED` | judge | `operation` or `file` is empty. |
| `NOT_JUDGED` | wrap | `.brudos/judgments.json` does not exist. |
| `INVALID_JUDGMENTS` | wrap | The judgments file has no `judgments` array. |
| `WRAP_FAILED` | wrap | `brud wrap` exited non-zero. |
| `WRAP_OUTPUT_INVALID` | wrap | `brud wrap` did not print its JSON summary. |
| `WRAP_NO_MCP_CONFIG` | wrap | `brud wrap` did not write `brud.mcp.json`. |
| `NOT_WRAPPED` | list exposed | `brud.mcp.json` does not exist. |
| `INVALID_MCP_CONFIG` | list exposed | `brud.mcp.json` is not a JSON object. |
| `NO_COMPOSITION` | inspect | No `brud.config.json` at the resolved path. |
| `INSPECT_FAILED` | inspect | `brud inspect` exited non-zero; `findings` carries the CLI's checklist. |
| `INSPECT_OUTPUT_INVALID` | inspect | `brud inspect` did not print `participants` and `kinds` arrays. |

## Programmatic API

`runBrudInit(input, options?)`, `runBrudAnalyze(input, options?)`, `runBrudGraphRead(input, options?)`, `runBrudJudgeSave(input, options?)`, `runBrudWrap(input, options?)`, `runBrudListExposed(input)`, and `runBrudInspect(input, options?)`. `options.run` overrides the external command runner and `options.now` overrides the clock; both exist for tests.
