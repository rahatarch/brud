# BrudOS Docs 0.1.0

Documentation bundle for **BrudOS 0.1.0** (`docs-next/`).

## What's New

- **Complete Rust Guide (`08-rust/`):**
  - Added step-by-step tutorials for building sandboxed WebAssembly extensions with `brud-sdk` (`brud init --guest --lang rust`, request routing, capability checks, and `brud pack --verify`).
  - Added a dedicated host application guide (`08-rust/daemon-client.md`) for `brud-daemon-client`, showing how Rust desktop apps, CLIs, and backend services connect to `brud-daemon` over an encrypted local socket and call both Rust and JavaScript/TypeScript participants.
  - Added the `brud-sdk` API reference (`08-rust/sdk-reference.md`) and a guide comparing sandboxed WebAssembly vs. trusted native Rust addons (`08-rust/native-and-wasm.md`), including `requires.official` and outbound call guidance.
- **Pre-Built Components Guide (`01-introduction/prebuilt-components.md`):**
  - Added a dedicated page listing official pre-built packages (`@brud/db` for isolated storage and encrypted secrets, `@brud/workspace` for shared project root configuration) so developers and AI assistants reuse existing capabilities instead of rebuilding them.
  - Added an explicit notice for AI assistants to read participant-specific documentation and TypeScript definitions directly from `node_modules/@brud/<package>/`.
- **AI Agent Decision Matrix (`AI-AGENT-GUIDE.md`):**
  - Added a **When to Use What** table covering `@brud/db`, `@brud/workspace`, structured `exposes` APIs vs. text `kinds` and `operations`, sandboxed WebAssembly vs. official native addons, in-process `bootKernel()` vs. background daemon, and pull-based `events` vs. synchronous `interceptionPoints`.
- **CLI, Daemon, & `v0.1.0` Alignment:**
  - Updated `README.md`, `01-introduction/package-overview.md`, and `02-getting-started/the-brud-cli.md` for `v0.1.0` (including `--lang rust` and native Rust builds via `brud pack`).
  - Documented `tieLifetimeToClient` and `--parent-pid` in `05-daemon/connect-a-client.md` for tying a spawned daemon's lifetime to its client process.
  - Fixed standalone bundle links and removed internal jargon across the docs for clearer reading.

## Download

- **This version (`0.1.0`):** `https://github.com/rahatarch/brud/releases/download/docs-v0.1.0/brud-docs.zip`
- **Latest:** `https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip`
