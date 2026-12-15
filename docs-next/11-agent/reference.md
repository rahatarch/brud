---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/brud-init.ts
---

# Reference

## MCP server

`brud-agent` serves MCP over stdio (newline-delimited JSON-RPC 2.0). It advertises `tools/listChanged: false` and one tool.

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

## Result

| Field | Meaning |
|---|---|
| `ok` | Whether the call succeeded. |
| `alreadyInitialized` | The directory was already a project made by `brud init`. |
| `projectPath` | Absolute project directory. |
| `name` | Participant/project name (normalized folder base name). |
| `kind`, `guest`, `language` | What was scaffolded. |
| `packageManager` | Always `npm`. |
| `install` | Whether install was requested. |
| `configWritten` | Whether `brud.config.json` was written (requires an installed kernel). |
| `needsFinish` | `true` when `configWritten` is false. Run `brud init --finish` after installing dependencies. |
| `files` | Files reported by `brud init --json`. Empty on an already-initialized result. |
| `phase` | `scaffolded` or `installed`. |
| `stateDir` | The `.brudos/` directory. |
| `createdAt` | When this call recorded the project. |
| `error` | `{ code, message }` when `ok` is false. |

## Error codes

| Code | Meaning |
|---|---|
| `UNSUPPORTED_PACKAGE_MANAGER` | A package manager other than npm was requested. |
| `MUTUALLY_EXCLUSIVE` | `kind` and `guest` were both true. |
| `LANGUAGE_REQUIRES_GUEST` | `language` was given without `guest`. |
| `INVALID_NAME` | The folder name normalizes to an empty participant name. |
| `PROJECT_NOT_EMPTY` | The directory has files and is not a project made by `brud init`. |
| `INIT_EXISTS` | The CLI refused to overwrite existing files. |
| `INIT_FAILED` | `brud init` exited non-zero. |
| `INIT_OUTPUT_INVALID` | `brud init` did not print the expected JSON. |
| `CLI_NOT_FOUND` | The Brud CLI could not be run. |

## Programmatic API

`runBrudInit(input, options?)` returns `BrudInitResult`. `options.run(args, cwd)` overrides how the CLI is invoked; `options.now()` overrides the clock. Both exist for tests.
