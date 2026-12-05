# BrudOS Docs 0.1.2

Documentation bundle for **BrudOS 0.1.2** (`docs-next/`).

## What's New

- **Complete `@brud/cli` Documentation Suite (`04-cli/`):**
  - Added the full 8-page production documentation suite (`README`, `install`, `usage`, `reference`, `config-and-security`, `troubleshooting`, `limits`, `for-agents`) for `@brud/cli`, covering all 12 subcommands (`doctor`, `init`, `check`, `run`, `call`, `kinds`, `inspect`, `add`, `pack`, `seal`, `mcp`, and `connect`).
  - Documented machine-wide installation with `npm install -g @brud/cli`, including install verification, global options, exit codes, and command-level troubleshooting.
- **`brud connect` AI Client Presets:**
  - Added comprehensive documentation for all 10 supported AI client presets: Claude Desktop (`claude`), Claude Code (`claude-code`), Cursor, Windsurf, Antigravity, Kilo Code, Hermes Agent, Zed Editor, DeepSeek harness (`dsh`), and Cline.
  - Documented each preset's global and project-local configuration paths across Linux, macOS, and Windows, plus stdio and Streamable HTTP wiring.
  - Documented JSONC comment and trailing-comma tolerance in client config files, along with the `--force` flag for overwriting conflicting MCP entries.
- **Client Configuration Safety:**
  - Documented backup-before-write behavior, conflict handling with `CONNECT_CONFLICT`, `--name` to avoid collisions, and `--config-file` for explicit targets.

## Download

- **This version (`0.1.2`):** `https://github.com/rahatarch/brud/releases/download/docs-v0.1.2/brud-docs.zip`
- **Latest:** `https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip`
