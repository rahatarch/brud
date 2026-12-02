# `@brud/db` API Reference

All operations are automatically scoped to the caller's verified BrudOS identity (`caller.identity`). Callers cannot read, write, or list another caller's namespace.

---

## `brud.db` (Key-Value Document Store)

**Scope:** `any` | **Version:** `1`

### `get<T = unknown>(key: string): Promise<T | null>`
Reads a stored value by key. Returns `null` if the key does not exist.

### `set(key: string, value: unknown): Promise<void>`
Creates or overwrites a JSON-serializable value at `key`.

### `update<T extends Record<string, unknown>>(key: string, patch: Partial<T>): Promise<T>`
Atomically merges `patch` into an existing object at `key` (or creates a new object if `key` does not exist or is not an object) and returns the updated object. Concurrent `update()` calls on the same key are serialized per `(namespace, key)`.

### `has(key: string): Promise<boolean>`
Returns `true` if `key` exists in the caller's namespace, `false` otherwise.

### `list(prefix?: string): Promise<string[]>`
Returns a sorted array of keys in the caller's namespace, optionally filtered by `prefix`.

### `delete(key: string): Promise<boolean>`
Deletes `key` from the caller's namespace. Returns `true` if a record was deleted, `false` if it did not exist.

---

## `brud.secrets` (Encrypted Secrets Store)

**Scope:** `runtime` | **Version:** `1`  
Secrets are encrypted at rest with AES-256-GCM using the configured master key.

### `set(key: string, plaintext: string, metadata?: Readonly<Record<string, unknown>>): Promise<void>`
Encrypts and stores `plaintext` under `key`. Automatically increments `version` if `key` already exists.

### `get(key: string): Promise<string | null>`
Decrypts and returns the plaintext secret, or `null` if not found. Throws a sanitized `Failed to decrypt secret` error if decryption fails.

### `has(key: string): Promise<boolean>`
Returns `true` if a secret exists at `key`.

### `list(): Promise<SecretMetadata[]>`
Returns metadata (`key`, `version`, `createdAt`, `metadata`) for all secrets in the caller's namespace. **Never returns plaintext or ciphertext.**

### `delete(key: string): Promise<boolean>`
Deletes the secret at `key`. Returns `true` if deleted, `false` if not found.
