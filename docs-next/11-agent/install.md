---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/cli.ts
---

# Install `@brud/agent`

## Requirements

- Node.js 22 or newer.
- The Brud CLI, available as `brud` on `PATH` or via `BRUD_CLI_PATH`.

## Install

```bash
npm install @brud/agent
```

The package installs one binary:

```bash
brud-agent
```

## Connect an MCP client

Use a stdio server entry that runs the binary:

```json
{
  "mcpServers": {
    "brud-agent": {
      "command": "brud-agent",
      "args": []
    }
  }
}
```

If the CLI is not on `PATH`, pass it explicitly:

```json
{
  "mcpServers": {
    "brud-agent": {
      "command": "brud-agent",
      "args": [],
      "env": { "BRUD_CLI_PATH": "/path/to/node_modules/@brud/cli/dist/cli.js" }
    }
  }
}
```

## Check it works

List tools and confirm `brud_init` appears; the server reports its name and version during `initialize`.
