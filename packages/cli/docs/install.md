---
package: "@brud/cli"
version: "0.1.0"
status: stable
source: src/main.ts
---

# Install `@brud/cli`

## Prerequisites

- **Node.js `>=22`** (the CLI runs on the active Node version; `brud doctor` verifies it)
- A BrudOS project (for `check`, `run`, `call`, `kinds`, `inspect`, `add`, `pack`, `seal`, `mcp`) or an empty folder (for `init`)
- Peer dependencies when running execution commands inside a project:
  - `@brud/kernel` `^0.1.1`
  - `@brud/sdk` `^0.1.1`
  - `@brud/daemon` `^0.1.1` (for `--daemon` and daemon-backed `mcp`)

## Installation Paths

### Machine-Wide (Recommended)

```bash
npm install -g @brud/cli
brud --version
brud --help
```

The `brud` command is available everywhere. `brud connect` can write global client configs with `--global`.

### Project-Local (Zero Global Install)

```bash
npx @brud/cli --version
npx @brud/cli --help
npx @brud/cli init my-app
```

Use `npx` when you cannot or do not want a global install. The CLI detects ephemeral `npx` paths and falls back to `npx -y @brud/cli@<version>` for stdio MCP server commands written into client configs.

### As a Project Dev Dependency

```bash
npm install --save-dev @brud/cli
npx brud --version
```

Adds the CLI to the project's `package.json` so CI and collaborators get the same version.

## Verify the Install

```bash
brud --version
# or
npx @brud/cli --version
```

Expected output (with brand at a terminal, bare version in scripts):

```
brud 0.1.0 - set up, check, run, call and package BrudOS participants
```

```bash
brud --help
```

Shows the command table, global options, and exit codes.

```bash
brud doctor
```

Runs a read-only check of the machine, composition (if any), and daemon home. Exit 0 means the environment is healthy.

## Central Docs

[`docs-next/04-cli/install.md`](../../docs-next/04-cli/install.md)
