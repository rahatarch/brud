# `@brud/db`

**Safe, built-in data and secrets storage for BrudOS apps.**

`@brud/db` gives your app and its connected tools a simple place to save data and store sensitive credentials—without letting different callers see each other's information.

---

## What it does

- **Keeps each caller's data separate:** Every caller gets its own private storage space automatically. One caller can never read, change, or delete another caller's data or secrets.
- **Protects sensitive credentials:** Passwords, API keys, and tokens are encrypted before being saved and are never returned in listings.
- **Works where you need it:** Store data in memory for fast tests, in local files, or in a SQLite database—all using the same simple methods.
- **Safe under concurrent updates:** Simultaneous updates to the same record are queued safely so changes don't overwrite each other.

## Storage options

| Option | Best for | Configuration |
|:--|:--|:--|
| **Memory** (default) | Fast local testing | `db.driver: "memory"` |
| **File** | Simple local persistence | `db.driver: "file"`, `db.path: "./data"` |
| **SQLite** | Larger or multi-connection apps | `db.driver: "sqlite"`, `db.path: "./data/app.db"` |

## Setup

Set an encryption key before storing secrets (via configuration `db.encryptionKey` or the `BRUD_DB_SECRET_KEY` environment variable):

```bash
export BRUD_DB_SECRET_KEY="your-strong-secret-key"
```

> **Note:** `@brud/db` requires an explicit encryption key and will refuse to start with a default or empty key.

## Usage

### Saving and reading data (`brud.db`)

- `get(key)` — Read a saved value (returns `null` if not found)
- `set(key, value)` — Save a value
- `update(key, patch)` — Safely merge new fields into an existing object
- `has(key)` — Check if a key exists
- `list(prefix?)` — List saved keys (optionally filtered by prefix)
- `delete(key)` — Remove a saved value

### Saving and reading secrets (`brud.secrets`)

- `set(key, secret, metadata?)` — Encrypt and save a sensitive value
- `get(key)` — Decrypt and read a saved secret (returns `null` if not found)
- `has(key)` — Check if a secret exists
- `list()` — List secret names and metadata without exposing the secret values
- `delete(key)` — Remove a saved secret

## Documentation & Benchmarks

- **[Developer Documentation](docs/README.md)** — Configuration, full API reference, and AI agent guide.
- **[Performance & Reliability Benchmarks](BENCHMARKS.md)** — Measured 100K-record scale, 10 MB payloads, concurrency, and 5-minute sustained workload results.

## Testing

```bash
npm run test --workspace @brud/db
```
