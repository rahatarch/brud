---
package: "@brud/workspace"
version: "0.1.0"
status: stable
source: src/index.ts
---

# `@brud/workspace`

`@brud/workspace` is the zero-dependency workspace path authority for BrudOS compositions. It exposes `brud.workspace` so services, plugins, and host callers share one authoritative workspace root without reading environment variables or filesystem state directly.

## Why Zero `node:*` Imports Matter

`@brud/workspace` imports zero `node:*` built-in modules (`node:fs`, `node:path`, `node:os`, etc.). Because it is pure TypeScript/JavaScript with no host I/O, it runs safely both as an official native participant and inside the BrudOS WASM cage.

## Role in Filesystem Containment

Instead of every service inventing its own root directory or trusting unvalidated paths, `@brud/workspace` provides the single normalized root (`getWorkspacePath()`) and allowed root list (`getRoots()`). Consuming filesystem and validation services resolve `brud.workspace` to enforce sandbox containment and reject path traversal escapes.

## Documentation Pages

- [Installation](install.md)
- [Usage](usage.md)
- [API Reference](reference.md)
- [Configuration & Security](config-and-security.md)
- [Troubleshooting](troubleshooting.md)
- [Limits](limits.md)
- [For AI Agents](for-agents.md)

## What It Cannot Do

- It does not read, write, stat, or watch files on disk.
- It does not resolve symlinks or normalize relative paths inside consumer operations—consuming services are responsible for enforcing containment against the returned roots.
