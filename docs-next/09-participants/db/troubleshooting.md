---
package: "@brud/db"
version: "0.1.0"
status: stable
source: src/core/DatabaseService.ts
---

# Troubleshooting `@brud/db`

## `SecretsVault requires an explicit encryption key (config.encryptionKey or BRUD_DB_SECRET_KEY)`

- **Cause:** Neither `db.encryptionKey` (in `DatabaseConfig` / composition options) nor `process.env.BRUD_DB_SECRET_KEY` was set when `DatabaseService` constructed `SecretsVault`.
- **Fix:** Export `BRUD_DB_SECRET_KEY` in the environment before booting the kernel, or pass `db.encryptionKey` in `options`:
  ```bash
  export BRUD_DB_SECRET_KEY="$(openssl rand -hex 32)"
  ```

## `Failed to decrypt secret`

- **Cause:** The `encryptionKey` / `BRUD_DB_SECRET_KEY` used on read does not match the key used when the secret was encrypted, or the stored `cipherText` / `iv` / `tag` was corrupted or tampered with.
- **Fix:** Restore the original `BRUD_DB_SECRET_KEY`. If the key was intentionally rotated without re-encrypting existing secrets, delete and re-write the affected secret entries.

## `Verified caller identity is required`

- **Cause:** `DatabaseService.getNamespace(callerId)` was called with an empty or `undefined` caller identity.
- **Fix:** Always invoke `brud.db` and `brud.secrets` through a resolved kernel exposure (`registry.resolve('brud.db')`) so the kernel supplies `caller.identity`. If calling `DatabaseService` directly in unit tests, pass a non-empty string to `getNamespace('test-caller')`.

## `Storage key must be a non-empty string` (`TypeError`)

- **Cause:** A `get`, `set`, `delete`, `has`, `update`, or secret operation received `""`, whitespace-only text, or a non-string key.
- **Fix:** Pass a non-empty string key (for example `'user:42'`).

## File Permission or Directory Access Errors (`EACCES` / `EPERM` / `ENOENT`)

- **Cause:** `FileDriver` (`0o700` directories, `0o600` files) or `SQLiteDriver` cannot create or write inside `db.path` (default `./.brud-data` for `file`).
- **Fix:** Ensure the process user owns the target directory and has read/write/execute permissions, or point `db.path` to a writable application data directory.
