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

Run the setup command and pick your AI client:

```bash
npx @brud/agent setup
```

It lists the supported clients (`claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh`, `deepseek`, `cline`), writes a `brud-agent` stdio entry to that client's config, backs up any existing config first, and prints the config path (and backup path, if one was written). Running it again when the entry is already present reports that it is already registered and writes nothing.

Select a client without the prompt:

```bash
npx @brud/agent setup --client cursor
```

Write a specific config file instead of the client's default path:

```bash
npx @brud/agent setup --client cursor --config-file ./mcp.json
```

`--global` selects the user-global config path where the client preset has one. The written entry launches the agent: when `brud-agent` is locally resolvable (the project's `node_modules/.bin/brud-agent` or an installed `@brud/agent` entrypoint), setup writes that command; otherwise — including when run through `npx` or from a temporary directory — it writes `npx -y @brud/agent@<version>` so the client can launch the agent without a global install. Setup does not run `npx` itself.

Or add the stdio server entry yourself:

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
