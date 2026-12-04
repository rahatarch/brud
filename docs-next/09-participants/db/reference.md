---
package: "@brud/db"
version: "0.1.0"
status: stable
source: src/index.ts
---

# `@brud/db` API Reference

## Public Exports (`src/index.ts`)

| Export | Kind | Description |
|:--|:--|:--|
| `createService` | Participant | BrudOS participant definition (`id: 'brud.db'`, `tier: 'userland'`). |
| `DatabaseService` | Class | Core storage and secrets coordinator with per-key update locking. |
| `MemoryDriver` | Class | In-memory `StorageDriver` (`name: 'memory'`). |
| `FileDriver` | Class | Atomic JSON-file `StorageDriver` (`name: 'file'`). |
| `SQLiteDriver` | Class | `node:sqlite` `StorageDriver` (`name: 'sqlite'`). |
| `SecretsVault` | Class | AES-256-GCM encrypt/decrypt helper. |

Exported TypeScript types: `DatabaseConfig`, `DbExposure`, `SecretsExposure`, `SecretMetadata`, `SecretRecord`, `StorageDriver`, `StorageRecord`.

---

## `DatabaseConfig`

```ts
export interface DatabaseConfig {
  readonly driver?: 'memory' | 'file' | 'sqlite';
  readonly path?: string;
  readonly encryptionKey?: string;
}
```

When booted via `createService`, options are read from `ctx.options` or `ctx.bootOptions` using keys `db.driver`, `db.path`, and `db.encryptionKey`.

---

## `brud.db` Exposure (`version: 1`, `scope: 'any'`)

```ts
export interface DbExposure {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  has(key: string): Promise<boolean>;
  list(prefix?: string): Promise<string[]>;
  update<T extends Record<string, unknown>>(key: string, patch: Partial<T>): Promise<T>;
}
```

| Method | Parameters | Returns | Behavior |
|:--|:--|:--|:--|
| `get<T>(key)` | `key: string` | `Promise<T \| null>` | Returns stored value or `null` if absent. |
| `set(key, value)` | `key: string`, `value: unknown` | `Promise<void>` | Inserts or overwrites JSON-serializable value. |
| `delete(key)` | `key: string` | `Promise<boolean>` | Returns `true` if deleted, `false` if absent. |
| `has(key)` | `key: string` | `Promise<boolean>` | Returns `true` if key exists. |
| `list(prefix?)` | `prefix?: string` | `Promise<string[]>` | Lists keys in caller's namespace, optionally filtered by `prefix`. |
| `update<T>(key, patch)` | `key: string`, `patch: Partial<T>` | `Promise<T>` | Atomically merges `patch` into existing object (or creates `{ ...patch }`). |

---

## `brud.secrets` Exposure (`version: 1`, `scope: 'runtime'`)

```ts
export interface SecretsExposure {
  get(key: string): Promise<string | null>;
  set(key: string, plaintext: string, metadata?: Readonly<Record<string, unknown>>): Promise<void>;
  delete(key: string): Promise<boolean>;
  has(key: string): Promise<boolean>;
  list(): Promise<SecretMetadata[]>;
}
```

| Method | Parameters | Returns | Behavior |
|:--|:--|:--|:--|
| `get(key)` | `key: string` | `Promise<string \| null>` | Decrypts and returns plaintext, or `null` if absent. |
| `set(key, plaintext, metadata?)` | `key: string`, `plaintext: string`, `metadata?` | `Promise<void>` | Encrypts plaintext with AES-256-GCM and increments `version` on update. |
| `delete(key)` | `key: string` | `Promise<boolean>` | Removes encrypted secret record. |
| `has(key)` | `key: string` | `Promise<boolean>` | Returns `true` if secret exists. |
| `list()` | — | `Promise<SecretMetadata[]>` | Returns `{ key, version, createdAt, metadata? }` without secret values. |

---

## `DatabaseService` & `SecretsVault`

- `DatabaseService.initialize(): Promise<void>` — Initializes the selected `StorageDriver` (called automatically on `onRunning` and lazily on first operation).
- `DatabaseService.shutdown(): Promise<void>` — Closes the active `StorageDriver`.
- `DatabaseService.getNamespace(callerId?: string): string` — Returns the SHA-256 hex namespace for `callerId`.
- `SecretsVault.encrypt(key, plaintext, metadata?, version = 1): SecretRecord`
- `SecretsVault.decrypt(record): string`
