---
package: "@brud/db"
version: "0.1.0"
status: stable
source: src/index.ts
---

# `@brud/db`

`@brud/db` is the official storage and secrets participant for BrudOS compositions. It exposes two capability-checked APIs—key-value document storage (`brud.db`) and an AES-256-GCM encrypted secrets vault (`brud.secrets`)—isolated per verified caller identity.

## What It Provides

- **Caller-isolated namespaces:** Every caller is partitioned by the SHA-256 digest of its kernel-issued `caller.identity`. One participant cannot read, list, update, or delete another caller's records or secrets.
- **Three storage drivers:**
  - `memory` (`MemoryDriver`): Fast in-memory `Map` storage with `structuredClone` isolation (default).
  - `file` (`FileDriver`): Atomic JSON persistence on disk (`0700` directories, `0600` files).
  - `sqlite` (`SQLiteDriver`): Single-file SQLite persistence via Node.js `node:sqlite` (`WAL` mode, `STRICT` tables).
- **Encrypted secrets vault:** `brud.secrets` encrypts values with AES-256-GCM using a random 96-bit IV and a SHA-256-derived 256-bit key before passing records to the active driver.

## Documentation Pages

- [Installation](install.md)
- [Usage](usage.md)
- [API Reference](reference.md)
- [Configuration & Security](config-and-security.md)
- [Troubleshooting](troubleshooting.md)
- [Limits](limits.md)
- [For AI Agents](for-agents.md)

## What It Cannot Do

- It is a local, single-host storage participant—not a distributed or networked database.
- It does not provide multi-process advisory locking for the `file` driver; concurrent `update()` serialization is in-process only.
