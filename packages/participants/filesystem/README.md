# `@brud/filesystem`

**Contained, atomic, durable file operations for BrudOS participants.**

`@brud/filesystem` is the official filesystem participant for BrudOS. It gives your composition one capability-gated API (`brud.filesystem`) for reading, writing, renaming, copying, and deleting files and directories inside a workspace boundary.

## What it does

- **Keeps every operation inside the workspace:** traversal, absolute escapes, sibling-prefix paths, and symlink escapes are rejected before any driver call.
- **Writes atomically:** payloads stage to unique sibling files, flush with `fsync`, and publish by rename or atomic hard link.
- **Protects sensitive paths:** `.git`, `.brud/history`, `.brud/settings.json`, and `.brudignore` are denied, and `.brudignore` rules are enforced.
- **Controls access per caller:** `fs:write` gets the writer handle, `fs:read` gets a read-only view, and other callers are refused.
- **Handles stress safely:** per-path write locking, bounded write size and path length, and stale staging cleanup at startup.

## Setup

```bash
npm install @brud/filesystem @brud/workspace
```

Configure `@brud/workspace` with `workspace.path`, then register `@brud/filesystem` as an official participant. Callers request `fs:read` and/or `fs:write`.

## Documentation

- **[Developer Documentation](docs/README.md)** — Install, usage, API reference, security, limits, troubleshooting, and AI agent guide.
- **Platform documentation** — `docs-next/09-participants/filesystem/`.

## Testing

```bash
npm test --workspace @brud/filesystem
```
