# Pre-Built Components

Before building custom infrastructure, check whether an official pre-built BrudOS participant already solves your problem. Using pre-built components avoids re-implementing isolation, validation, and kernel integration from scratch.

> **Note for AI Agents:** Participant-specific documentation, usage examples, and exact type definitions live inside each downloaded package under `node_modules/@brud/<package>/` (such as `README.md`, `docs/` where bundled, and `dist/*.d.ts`). **Read the documentation directly from the installed package** before calling its APIs or writing a wrapper—never guess method signatures or re-implement what the package already provides.

---

## Available Pre-Built Participants

| Package | What it provides | When to use it | Install |
|---|---|---|---|
| **`@brud/db`** | Per-caller isolated data storage (`memory`, `file`, or `sqlite` drivers), safe concurrent updates, and encrypted secrets storage. | You need persistent JSON data, per-caller data isolation, or encrypted storage for API keys, tokens, or passwords. | `npm install @brud/db` |
| **`@brud/workspace`** | Single-source workspace root path configuration (`workspace.path` / `workspace.root`) shared safely with other participants. | Your app and its connected tools need a single agreed project folder without exposing full startup options. | `npm install @brud/workspace` |

---

## Quick Usage Notes

### `@brud/db`
- Keeps each caller's data isolated automatically so one participant cannot read or overwrite another caller's records or secrets.
- Supports `db.driver` (`"memory"`, `"file"`, or `"sqlite"`) and `db.path`, plus `db.encryptionKey` or `BRUD_DB_SECRET_KEY` for encrypted secrets.
- Read `node_modules/@brud/db/README.md` and `node_modules/@brud/db/dist/index.d.ts` after installing for exact method signatures.

### `@brud/workspace`
- The host passes `'workspace.path'` in `bootKernel(configPath, { options: { 'workspace.path': '/path/to/project' } })`.
- Other participants request access to the workspace exposure instead of reading host startup options directly.
- Read `node_modules/@brud/workspace/README.md` and `node_modules/@brud/workspace/dist/index.d.ts` after installing for exact usage.
