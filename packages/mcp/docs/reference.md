---
package: "@brud/mcp"
version: "0.1.0"
status: beta
source: src/index.ts
---

# API & CLI Reference

## CLI (`brud-mcp`)

Binary entry point: `dist/cli.js` (`bin.brud-mcp`).

| Flag | Description | Default |
|:--|:--|:--|
| `--config <path>` | Path to a `.json` config file or directory containing `brud.mcp.json` | `process.cwd()` |
| `--home <dir>` | Daemon and panel home directory | `config.home` or `${cwd}/.brud` |
| `--client <name>` | Sets the default client identifier used for daemon connections; if neither `--client` nor MCP `clientInfo.name` is provided on a call, audit logs fall back to `'ai-client'` | `config.name` (`'app'`) for daemon connection; `'ai-client'` in call logs |

> **Connecting clients via `@brud/cli`:** Run `npx @brud/cli connect <client> [--global] [--force]` (`claude`, `claude-code`, `cursor`, `windsurf`, `antigravity`, `kilo`, `hermes`, `zed`, `dsh`, `cline`). Pass `--force` to overwrite an existing conflicting entry (a timestamped `.bak` backup is always created first).

## Public Exports (`src/index.ts`)

### Server & Transports
- `createBrudMcpServer(options)`: Builds a configured `@modelcontextprotocol/server` `Server` wired to a `KernelExecutor`.
- `startStdioMcpBridge(options: BrudMcpServerOptions)`: Starts the stdio MCP bridge backed by `@brud/daemon` (`tier: 'ai'`) and `acquireSharedPanel`. Returns `{ stdio, panel, executor }`.
- `serveMcp(kernel: EmbeddedKernel, options)`: Serves MCP over stdio directly from an in-process `EmbeddedKernel`. Returns `Promise<StdioServerHandle>`.
- `serveMcpHttp(kernel: EmbeddedKernel, options?: ServeMcpHttpOptions)`: Serves Streamable HTTP on `http://127.0.0.1:<port>/mcp`. Returns `ServeMcpHttpHandle` (`{ url, tokenPath, panelUrl?, close() }`).
- `startStdioHttpRelay(options: StdioHttpRelayOptions)`: Forwards stdio JSON-RPC lines to a running `serveMcpHttp` endpoint. Returns `StdioHttpRelayHandle` (`{ exitedImmediately, done, close() }`).

### Embedded Kernel (`src/embedded.ts`)

`serveMcp` and `serveMcpHttp` accept an `EmbeddedKernel`. `@brud/mcp` defines this structural interface locally so neither transport statically imports `@brud/kernel`. A real `@brud/kernel` `BrudKernel` satisfies it.

- `EmbeddedKernel`:
  - `runHostCall<T>(session: EmbeddedHostSession, operation: () => T): T` — runs work inside a host-origin kernel call chain.
  - `requestAccess(caller: EmbeddedServiceContext, token: unknown): unknown` — resolves a kernel service such as the exposed API registry.
  - `readObservations?(): readonly unknown[]` — optional observation stream used to enrich refusal reasons.
- `EmbeddedHostSession`: `{ capabilities?: Iterable<string> }` — the capabilities the embedded MCP caller declares.
- `EmbeddedServiceContext`: `{ callerId: string; tier: string; options: Readonly<Record<string, unknown>> }` — caller context passed to `requestAccess`.
- `EmbeddedApiRegistry` / `SyntaxRouteHandle`: the `syntax.route` router handle resolved from the exposed API registry.
- `@brud/kernel` is loaded on demand with a cached dynamic `import()` the first time an embedded executor resolves the registry; importing `@brud/mcp` never loads the kernel package.

### Configuration & Mapping
- `DEFAULT_MCP_CONFIG`: `{ name: 'app', risk: {}, defaultRisk: 'ask', ttlMs: 2_000 }`.
- `loadMcpConfig(configOrDir?: string): BrudMcpConfig`: Loads `brud.mcp.json` or a nested `mcp` object; returns `DEFAULT_MCP_CONFIG` on `ENOENT`.
- `matchesOperationPattern(pattern, kind, operation): boolean`: Matches `kind.operation` against glob `*` patterns.
- `isOperationExposed(config, kind, operation): boolean`: Evaluates `hide` (precedence) then `expose`.
- `resolveRiskLevel(config, kind, operation): RiskLevel`: Resolves `'allow' | 'ask' | 'block'`.
- `mapKindsToMcpTools(kinds, config): readonly MappedMcpTool[]`: Maps `kernel.kinds` metadata to sorted MCP tool definitions (`<kind>_<operation>`, or `<kind>_call` with `{ operation, params }` for open kinds without declared operations). Tools with risk `ask` carry the `ASK_CONFIRMATION_PREFIX` description prefix and `{ readOnlyHint: false, destructiveHint: true }`; `allow` tools carry `{ readOnlyHint: true, destructiveHint: false }`.

### Serialization & Validation
- `serializeBrudCall(kind, operation, args?, inputSchema?, injectedParams?): string`: Serializes one call into a `[BRUD]` / `[CALL kind op]` / `[END]` / `[/BRUD]` document. A parameter whose `inputSchema.properties.<name>` carries `protected: true` is written as a `{name}` … `{/name}` block, because the kernel refuses that parameter in the one-line form; every other parameter stays one line. A protected value must be a string and must not contain its own closing tag.
- `decodeBrudParams(rawParams, inputSchema?): Record<string, unknown>`: Decodes string parameters back into typed JSON values. A parameter marked `protected: true` is returned as the literal string, whatever its declared type, because the kernel delivers its body unchanged.

### Daemon Bridge, Logging, Panel & HTTP Security
- `createDaemonExecutor(options)` / `createEmbeddedKernelExecutor(kernel, capabilities?)` / `interpretRouteResult(routed)`
- `McpLogger` / `redactSecrets(value)`
- `acquireSharedPanel({ home, logger })`
- `loadOrCreateOwnerTokenFile(tokenPath)` / `writeOwnerTokenFile(tokenPath)` / `rotateOwnerTokenFile(tokenPath)` / `restrictOwnerFilePermissions(filePath)`

## Error Classes

| Error Class | `code` | Thrown When |
|:--|:--|:--|
| `InjectionGuardError` | `MCP_INJECTION_REJECTED` | Invalid `kind`/`operation` identifier, raw `\r`/`\n` in a one-line value, forbidden tokens (`[END]`, `[/BRUD]`, `[BRUD]`, `[CALL`), `{/...}` closing tags in a one-line value, or a protected body that contains its own closing tag. Newlines and control tokens are allowed inside a protected body. |
| `SchemaValidationError` | `MCP_SCHEMA_INVALID` | Forbidden keys (`__proto__`, `constructor`, `prototype`), undeclared keys, missing required keys, `undefined`, or non-finite numbers. |
| `DaemonConnectionSetupError` | `MCP_DAEMON_SETUP_ERROR` | Non-`'ai'` tier passed to `assertAiTier`, missing `daemon.json`, or daemon startup failure. |
