---
package: "@brud/filesystem"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# `@brud/filesystem`

`@brud/filesystem` is the official production filesystem participant for BrudOS. It gives compositions contained, durable, atomic file operations through one capability-gated exposure (`brud.filesystem`).

## What It Provides

- **Workspace containment:** every caller path is resolved through the workspace authority (`brud.workspace` giver or an explicit root) and checked for traversal, absolute-path escapes, sibling-prefix escapes, and symlink escapes before any storage driver call.
- **Atomic durable writes:** payloads stage to an unpredictable sibling file (`.<name>.<pid>.<uuid>.tmp`) created with exclusive-create semantics, flushed with `fsync`, then published by rename or atomic hard link.
- **Per-target serialization:** concurrent writes to the same canonical path run one at a time and never tear.
- **A10 protected paths:** `.git`, `.brud/history`, `.brud/settings.json`, and `.brudignore` are denied for reads and mutations. User rules in `.brudignore` are also enforced and filtered from directory listings.
- **Caller-shaped access:** `fs:write` callers get the writer handle, `fs:read` callers get a `ReadOnlyFacade`, and callers with neither capability are refused. Official callers can subscribe to `brud.filesystem.journal`.
- **Bounded resources:** configurable write size and path length limits are checked before staging.

## Exposures

| Exposure | Version | Scope | Policy | Purpose |
|:--|:--|:--|:--|:--|
| `brud.filesystem` | 1 | `any` | capability `fs:read` | File and directory operations, projected per caller. |
| `brud.filesystem.journal` | 1 | `any` | `official: true` | Subscribe to pre/post mutation descriptors. |

## Documentation Pages

- [Installation](install.md)
- [Usage](usage.md)
- [API Reference](reference.md)
- [Configuration & Security](config-and-security.md)
- [Troubleshooting](troubleshooting.md)
- [Limits](limits.md)
- [For AI Agents](for-agents.md)

## What It Cannot Do

- It is a local, single-host participant; it does not replicate files across machines.
- It does not stream payloads: each write buffers the full payload in memory and enforces `filesystem.maxFileBytes`.
- It does not create symlinks; it refuses operations that escape through existing symlinks.
- It does not wrap other participants' filesystem code; other participants call `brud.filesystem` through the kernel.
