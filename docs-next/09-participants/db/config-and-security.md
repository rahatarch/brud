---
package: "@brud/db"
version: "0.1.0"
status: stable
source: src/core/DatabaseService.ts
---

# Configuration & Security

## Configuration Options

When `@brud/db` is loaded as a participant, `createService` reads configuration from `ctx.options` (falling back to `ctx.bootOptions`):

| Option Key | Type | Default | Description |
|:--|:--|:--|:--|
| `db.driver` | `'memory' \| 'file' \| 'sqlite'` | `'memory'` | Storage backend driver. |
| `db.path` | `string` | `./.brud-data` (`file`) or `:memory:` (`sqlite`) | Directory path for `file`, or database file path for `sqlite`. |
| `db.encryptionKey` | `string` | `process.env.BRUD_DB_SECRET_KEY` | Master secret used by `SecretsVault` to derive the AES-256-GCM key. |

---

## Driver Storage Mechanics

### `memory` (`MemoryDriver`)
- Stores records in nested `Map` instances in process memory.
- Clones values with `structuredClone()` on read and write so callers cannot mutate stored state by reference.
- All data is lost on shutdown or process restart.

### `file` (`FileDriver`)
- Root directory is created with mode `0o700` (owner-only).
- Keys are hashed with SHA-256 so arbitrary key strings never cause path traversal.
- Files are stored at:
  - `<rootDir>/<namespace>/entries/<sha256(key)>.json`
  - `<rootDir>/<namespace>/secrets/<sha256(key)>.json`
- Writes use atomic temp-file staging (`<file>.<pid>.<timestamp>.<uuid>.tmp` with mode `0o600`) followed by `rename()`.
- Serializes concurrent writes to the same key via an in-process per-key promise lock.

### `sqlite` (`SQLiteDriver`)
- Uses Node.js built-in `node:sqlite` (`DatabaseSync`).
- For on-disk paths (`dbPath !== ':memory:'`), creates parent directories and sets:
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA synchronous = NORMAL;`
- Sets `PRAGMA busy_timeout = 5000;` for all databases.
- Creates `STRICT` tables `entries(namespace, key, value, updated_at)` and `secrets(namespace, key, ciphertext, iv, tag, version, created_at, metadata)` with composite primary key `(namespace, key)`.

---

## Encryption (`SecretsVault`)

- **Algorithm:** `aes-256-gcm` via `node:crypto`.
- **Key derivation:** SHA-256 digest of `config.encryptionKey ?? process.env.BRUD_DB_SECRET_KEY`.
- **IV:** Fresh 96-bit (`randomBytes(12)`) initialization vector generated on every `encrypt()` call.
- **Authentication tag:** Stored alongside `cipherText` and `iv` (`tag`) and verified on every `decrypt()` call.
- **Metadata:** Stored unencrypted alongside the record so `list()` can inspect `key`, `version`, `createdAt`, and `metadata` without decrypting secrets.

---

## Caller Namespace Isolation

Every call to `brud.db` (`scope: 'any'`) or `brud.secrets` (`scope: 'runtime'`) resolves the caller's namespace via `DatabaseService.getNamespace(caller.identity)`:

```text
namespace = sha256(caller.identity.trim())
```

Calls without a verified `caller.identity` are rejected (`Verified caller identity is required`). Because every query and file path is scoped to `namespace`, callers cannot access another participant's data or secrets.
