# Changelog

## [0.1.1] - 2026-12-05

### Added
- **mcp:** `createDaemonExecutor` now reuses a running daemon first, then resolves a composition from the explicit config path, the project root, or the daemon home and spawns the daemon with that composition. When no composition is resolvable it throws `MCP_DAEMON_SETUP_ERROR` naming every searched path. The MCP bridge and the `brud mcp` default now agree with `brud connect` on the canonical local home `<cwd>/.brud`.
### Changed
- **mcp:** Moved `createEmbeddedKernelExecutor`, `SyntaxRouteHandle`, and the embedded executor into `packages/mcp/src/embedded.ts`. The module loads `@brud/kernel` with a cached dynamic `import()` and resolves `ExposedApiRegistryToken` inside `withSyntax` only when an embedded kernel is passed. `daemonBridge.ts` no longer statically imports `@brud/kernel` and re-exports `createEmbeddedKernelExecutor` for backward compatibility. `server.ts` and `httpServer.ts` now accept a local structural `EmbeddedKernel` interface instead of the kernel's `BrudKernel` type. `package.json` moves `@brud/kernel` from `dependencies` to an optional `peerDependencies` entry and keeps it in `devDependencies` for the embedded and real-kernel tests.
### Fixed
- **mcp:** Removed internal BrudOS branding from fallback tool descriptions in mapper.ts, default server name in config.ts, relay error messages in httpRelay.ts, dashboard headings in panelServer.ts, and control token error strings in serializer.ts.

## [0.1.0] - 2026-12-04

### Added
- **mcp:** Added in-chat human confirmation via MCP Multi Round-Trip Requests (MRTR) for ask-risk tools and real-time activity dashboard. (#67)
- **mcp:** Added BRUD_MCP_BOOT_VALUES environment file support so @brud/mcp forwards startup options when booting the kernel through @brud/daemon. (#55)
- **mcp:** Enforced M2 safe writes with allow/ask/block risk levels, injection-token rejection, maxOperations: 1 routing, and private refusal messages. (#53)
### Fixed
- **mcp:** Included package docs/ in the published tarball files list for @brud/mcp.
