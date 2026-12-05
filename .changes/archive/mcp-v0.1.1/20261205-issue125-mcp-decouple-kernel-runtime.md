---
group: mcp
component: mcp
type: Changed
bump: minor
issue: 125
pr: 0
breaking: false
---

Made `@brud/mcp` lighter to install: the `@brud/kernel` runtime is now an optional peer dependency, needed only when an app runs the kernel in-process through `serveMcp` or `serveMcpHttp`. The stdio daemon bridge and the HTTP relay install and run without any kernel package.

### Changelog

Moved `createEmbeddedKernelExecutor`, `SyntaxRouteHandle`, and the embedded executor into `packages/mcp/src/embedded.ts`. The module loads `@brud/kernel` with a cached dynamic `import()` and resolves `ExposedApiRegistryToken` inside `withSyntax` only when an embedded kernel is passed. `daemonBridge.ts` no longer statically imports `@brud/kernel` and re-exports `createEmbeddedKernelExecutor` for backward compatibility. `server.ts` and `httpServer.ts` now accept a local structural `EmbeddedKernel` interface instead of the kernel's `BrudKernel` type. `package.json` moves `@brud/kernel` from `dependencies` to an optional `peerDependencies` entry and keeps it in `devDependencies` for the embedded and real-kernel tests.
