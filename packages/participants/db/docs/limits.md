---
package: "@brud/db"
version: "0.1.0"
status: stable
source: src/core/DatabaseService.ts
---

# Limits & Boundaries

- **Single-host local storage:** `@brud/db` is an embedded, single-host storage participant. It does not support network replication, clustering, or remote database servers.
- **In-process update serialization:** `DatabaseService.update()` serializes read-modify-write patches using an in-process `Map` lock (`updateLocks`). Concurrent `update()` calls from separate OS processes against the same `FileDriver` directory are not coordinated by OS file locks.
- **`SQLiteDriver` memory vs. file persistence:** When `db.driver` is `'sqlite'` and `db.path` is omitted, `SQLiteDriver` defaults to `':memory:'` (ephemeral). Set `db.path` to a file path for durable WAL-mode persistence.
- **`MemoryDriver` default:** When `db.driver` is omitted, `createService` defaults to `'memory'`. Data is not persisted across restarts unless `'file'` or `'sqlite'` with a disk path is configured.
- **Scope restriction on `brud.secrets`:** `brud.secrets` is exposed with `scope: 'runtime'`. External `host` callers cannot resolve `brud.secrets` directly; only authorized runtime participants may access it.
- **JSON-serializable values:** `brud.db` stores JSON-compatible values (or values preserved by `structuredClone` in `MemoryDriver`); `FileDriver` and `SQLiteDriver` serialize values with `JSON.stringify` / `JSON.parse`.
