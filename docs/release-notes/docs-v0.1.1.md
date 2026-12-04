# BrudOS Docs 0.1.1

Documentation bundle for **BrudOS 0.1.1** (`docs-next/`).

## What's New

- **Participant & MCP Documentation Suites (`09-participants/`, `10-mcp/`):**
  - Added full 8-page production documentation suites (`README`, `install`, `usage`, `reference`, `config-and-security`, `troubleshooting`, `limits`, `for-agents`) for **`@brud/db`** (`09-participants/db/`) and **`@brud/workspace`** (`09-participants/workspace/`), aligned with their `0.1.0` releases.
  - Added full 8-page documentation suite for **`@brud/mcp`** (`10-mcp/`), covering the stdio daemon bridge (`brud-mcp`), embedded `serveMcp`, Streamable HTTP (`serveMcpHttp`), `startStdioHttpRelay`, `brud.mcp.json` risk rules (`allow`/`ask`/`block`), injection guards, and in-chat human confirmations (MRTR).
- **Automated `docs-next/` Sync (`scripts/docs-sync/`):**
  - Adopted `@brud/db`, `@brud/workspace`, and `@brud/mcp` in `scripts/docs-sync/packages.json` so package `docs/` and `docs-next/` stay byte-for-byte synchronized in CI (`npm run docs:check`).
- **Ecosystem Roles & Documentation Taxonomy (`docs/` vs `docs-next/`):**
  - Defined the separation between **BrudOS Developers** (`docs/` internal standards and runbooks) and **BrudOS Builders & AI Agents** (`docs-next/` public guides and package manuals).
- **Release Management, Versioning & Change Fragment Standards (`docs/standards/`):**
  - Published `release-management.md`, `versioning.md`, and `documentation.md`, backed by `.changes/unreleased/` Change Fragments, `npm run change`, `npm run check:changes`, and `--summary` support across release preparers.
- **Daemon & CLI Docs Updates:**
  - Documented same-user local socket/pipe peer acceptance (`05-daemon/`) and corrected `brud mcp` availability in `02-getting-started/`.

## Download

- **This version (`0.1.1`):** `https://github.com/rahatarch/brud/releases/download/docs-v0.1.1/brud-docs.zip`
- **Latest:** `https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip`
