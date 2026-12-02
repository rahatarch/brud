# BrudOS Docs 0.1.0

Documentation bundle for **BrudOS 0.1.0** (`docs-next/`).

## What's New

- **AI Agent Decision Matrix:** Added a **When to Use What** decision matrix in `AI-AGENT-GUIDE.md` covering `@brud/db`, `@brud/workspace`, `exposes` vs. `kinds` and `operations`, sandboxed WASM vs. official native addons, in-process `bootKernel()` vs. daemon, and `events` vs. `interceptionPoints`.
- **Pre-Built Components Page:** Added `01-introduction/prebuilt-components.md` documenting `@brud/db` and `@brud/workspace`, with guidance for AI agents to read participant-specific docs directly from `node_modules/@brud/<package>/`.
- **First-Class Rust Support (`08-rust/`):** Documented `brud-sdk`, `brud-daemon-client`, `--lang rust` and native addon packing in `brud pack`, `requires.official` / `PARTICIPANT_REQUIRES_OFFICIAL`, and outbound `brud.call` status in Rust WASM.
- **Daemon Process Lifetime & `v0.1.0` Alignment:** Documented `tieLifetimeToClient` / `--parent-pid` in `05-daemon/connect-a-client.md`, updated `v0.0.2` references to `v0.1.0`, fixed standalone `brud-docs.zip` link notes, and removed unnecessary internal jargon.

## Download

- **This version (`0.1.0`):** `https://github.com/rahatarch/brud/releases/download/docs-v0.1.0/brud-docs.zip`
- **Latest:** `https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip`
