---
package: "@brud/mcp"
version: "0.1.0"
status: beta
source: src/index.ts
---

# Install `@brud/mcp`

## Prerequisites

- **Node.js `>=22`**
- **BrudOS runtime:** `@brud/kernel`, `@brud/daemon`, and `@brud/protocol` (`^0.1.0`, installed automatically as dependencies of `@brud/mcp`).
- For daemon-backed stdio usage (`brud-mcp`): a BrudOS app with `brud.config.json` in the project root, an operator config at `<home>/daemon.json`, or an already running `brud-daemon`. The bridge starts the daemon on demand when a composition is available, so a separate daemon terminal is optional.

## Installation

```bash
npm install @brud/mcp
```

## Verify the Install

Confirm the package exports and the `brud-mcp` binary resolve in your project:

```bash
node -e "import('@brud/mcp').then((m) => console.log(Object.keys(m).sort().join(', ')))"
```

Expected output (abbreviated):

```text
DEFAULT_MCP_CONFIG, DaemonConnectionSetupError, InjectionGuardError, McpLogger, SchemaValidationError, ...
```

Confirm the `brud-mcp` CLI binary is installed:

```bash
ls -l node_modules/.bin/brud-mcp
```

Note: `brud-mcp` does not implement a `--help` flag; running `npx brud-mcp` immediately starts the stdio MCP bridge and waits for JSON-RPC frames on `stdin` (use `Ctrl+C` to exit if run interactively).

## Connect an MCP Client (Optional)

Register your app in a supported MCP client (`claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh`, or `cline`):

1. **Global CLI (recommended):** install `@brud/cli` once so `brud` is available machine-wide:
   ```bash
   npm install -g @brud/cli
   brud connect claude
   ```
2. **Local / `npx` fallback (zero global install):**
   ```bash
   npx @brud/cli connect claude
   ```

Central docs: [`docs-next/10-mcp/install.md`](../../docs-next/10-mcp/install.md).
