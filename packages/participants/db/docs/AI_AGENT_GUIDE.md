# `@brud/db` AI Agent Guide

Use this guide when integrating `@brud/db` into a BrudOS participant or application.

## Core Rules

1. **Always provide an encryption key:** Set `db.encryptionKey` in options or `BRUD_DB_SECRET_KEY` in the environment. Never expect a default/fallback key.
2. **Never pass a manual namespace:** Isolation is enforced automatically from `caller.identity`. Do not prefix keys with caller IDs as a security boundary.
3. **Use `sqlite` for production persistence:** Use `memory` for tests, `file` for simple per-key JSON files, and `sqlite` for production workloads with large datasets or frequent `list()` calls.
4. **Use `update()` for partial object merges:** `update(key, patch)` is protected by a per-key lock against concurrent write races.
5. **Never log `brud.secrets.get()` output:** `list()` is safe to log (metadata only); `get()` returns raw plaintext.
6. **Keys must be non-empty strings:** Empty or whitespace-only keys are rejected.
