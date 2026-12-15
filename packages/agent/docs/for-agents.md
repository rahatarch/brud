---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/mcp.ts
---

# For Agents

Precise instructions for an AI client driving `@brud/agent`.

## Preconditions

- Node.js `>=22`.
- The Brud CLI is available: `brud` on `PATH`, or `BRUD_CLI_PATH` points to its `dist/cli.js`.
- The agent server is connected over stdio and has completed `initialize`.

## Workflow

1. Call `tools/list` and confirm `brud_init` is present.
2. Call `brud_init` with:
   - `path`: the project directory the user wants.
   - `install`: `true` only when the user wants dependencies installed now. It defaults to `false`.
   - Optional `kind`, `guest`, `language`.
3. Read the result:
   - `ok: true`, `alreadyInitialized: false` — the project was created.
   - `ok: true`, `alreadyInitialized: true` — it already existed; do not run init again.
   - `ok: false` — read `error.code` and act below.
4. If `needsFinish` is true, the project has no `brud.config.json`. Install dependencies (`npm install`) and run `brud init --finish` before using it.

## Understand phase

1. Call `brud_analyze` with `path` (and optionally `groupSize`, default 500). Read `totalGroups`.
2. For each serial from 1 to `totalGroups`, call `brud_graph_read`. Read the group, or pass `skip: true` when the group is irrelevant to exposure.
3. Only after every group is `read` or `skipped`, call `brud_judge_save` with the judgments. The tool refuses while any group is unread and names it.
4. Each judgment is `{ operation, file, decision, reason? }` with `decision` one of `expose`, `internal`, `skip`.

Do not call `brud_judge_save` early. Its gate is the contract that the whole graph was considered.

## Errors and actions

| Code | Action |
|---|---|
| `CLI_NOT_FOUND` | Install the CLI, put `brud` on PATH, or set `BRUD_CLI_PATH`. |
| `PROJECT_NOT_EMPTY` | Choose another directory; do not delete the user's files. |
| `INIT_EXISTS` | Treat as already initialized; do not retry with `--force` (it does not exist). |
| `INIT_FAILED` | Show `error.message`; fix the cause before retrying. |
| `UNSUPPORTED_PACKAGE_MANAGER` | Use npm. |
| `MUTUALLY_EXCLUSIVE` | Pick `kind` or `guest`, not both. |
| `LANGUAGE_REQUIRES_GUEST` | Drop `language`, or set `guest: true`. |
| `INVALID_NAME` | Pick a directory whose name has letters or digits. |
| `GRAPHIFY_UNAVAILABLE` | Install `graphifyy` and put `graphify` on PATH; the agent does not install it. |
| `NOT_ANALYZED` | Run `brud_analyze` first. |
| `GROUP_OUT_OF_RANGE` | Use a serial in the reported valid range. |
| `UNREAD_GROUPS` | Read or skip the named groups, then call `brud_judge_save` again. |
| `FILE_NOT_READABLE` | Fix the relative `file` path or move it inside the project. |

## Rules

- Do not edit `.brud/`; it belongs to the kernel and daemon.
- Do not run `brud init` yourself when `brud_init` already returned `alreadyInitialized: true`.
- Do not claim dependencies were installed when `install` was `false`.
