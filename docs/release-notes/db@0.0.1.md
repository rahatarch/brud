# db 0.0.1

## Summary

First public release of `@brud/db` — safe, built-in data and secrets storage for BrudOS apps.

## What's New

- **Private storage per caller:** Every caller automatically gets its own isolated storage space, so one caller can never read, modify, or delete another caller's data or secrets.
- **Encrypted secrets storage:** Passwords, API keys, and tokens are encrypted before being saved and are never exposed in listings or error messages.
- **Three storage options:** Choose between **Memory** (fast local testing), **File** (owner-only per-key files on disk), and **SQLite** (production persistence with concurrent read/write support).
- **Safe concurrent updates:** Simultaneous updates to the same record are queued safely so changes never overwrite each other.
- **Documentation & benchmarks:** Includes developer documentation (`docs/`), an AI assistant guide, and verified 100K-record, 10 MB payload, and 5-minute sustained workload benchmarks (`BENCHMARKS.md`).

## Requirements

- Node.js 22 or newer
- An explicit encryption key via configuration (`db.encryptionKey`) or `BRUD_DB_SECRET_KEY`
