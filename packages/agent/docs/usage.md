---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/brud-init.ts
---

# Usage

## Start the MCP server

```bash
brud-agent
```

`brud-agent` speaks newline-delimited JSON-RPC on stdin/stdout. Point an MCP client at it, or run it directly for debugging. It needs the Brud CLI available: either `brud` on `PATH`, or `BRUD_CLI_PATH` set to the CLI's `dist/cli.js`.

## Call `brud_init`

```json
{
  "name": "brud_init",
  "arguments": {
    "path": "/work/demo",
    "install": false
  }
}
```

`path` is the project directory. The participant name is the folder's base name, tidied the same way `brud init` does (lower-case, hyphens). `install` defaults to `false`, so the tool never reaches the network unless you ask it to.

The result is returned as both text and structured content:

```json
{
  "ok": true,
  "alreadyInitialized": false,
  "projectPath": "/work/demo",
  "name": "demo",
  "kind": false,
  "guest": false,
  "language": null,
  "packageManager": "npm",
  "install": false,
  "configWritten": false,
  "needsFinish": true,
  "files": ["package.json", "README.md", "..."],
  "phase": "scaffolded",
  "stateDir": "/work/demo/.brudos",
  "createdAt": "2026-12-15T00:00:00.000Z"
}
```

`configWritten: false` means the kernel was not installed, so `brud.config.json` was not written. Install the project's dependencies (`npm install`) and run `brud init --finish` before using the project.

## Run it again

The tool is idempotent. Calling it on a project it already created returns `alreadyInitialized: true` and does not rewrite the manifest.

## State

After a successful init, `.brudos/` holds the agent's record of the project:

```text
.brudos/
  manifest.json   # name, path, package manager, kind/guest/language, CLI version, createdAt
  state.json      # phase (scaffolded | installed), last command, last result
  logs/
  cache/
```

`.brudos/` is separate from `.brud/` (the kernel and daemon runtime directory). The agent never creates or touches `.brud/`.
