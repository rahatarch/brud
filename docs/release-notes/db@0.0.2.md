# db 0.0.2

## Summary

Clean automated release of `@brud/db` — safe, built-in data and secrets storage for BrudOS apps.

## What's New

- **Private storage per caller:** Every caller automatically gets its own isolated storage space, so one caller can never read, modify, or delete another caller's data or secrets.
- **Encrypted secrets storage:** Passwords, API keys, and tokens are encrypted before being saved and are never exposed in listings or error messages.
- **Three storage options:** Choose between **Memory** (fast local testing), **File** (owner-only per-key files on disk), and **SQLite** (production persistence with concurrent read/write support).
- **Safe concurrent updates:** Simultaneous updates to the same record are queued safely so changes never overwrite each other.
