# Brud CLI 0.1.0

Bump type: MINOR

## Summary
The 0.1.0 graduation makes @brud/cli the supported install path for BrudOS tooling. brud connect now drives ten AI clients, adding Antigravity, Kilo Code, Hermes Agent, Zed Editor, and Cline alongside the existing presets, and it tolerates JSONC comments and trailing commas with a --force override for conflicting entries. The published tarball also ships the complete eight-page CLI documentation suite.

## Changes
### Added
- **cli:** Added the `antigravity` client preset to `brud connect`, supporting workspace `.agents/mcp_config.json` and global (`--global`) `~/.gemini/config/mcp_config.json` across Linux, macOS, and Windows.
- **cli:** Added the `cline` client preset to `brud connect`, configuring Cline MCP servers in `.cline/mcp_settings.json` (workspace) or `~/.cline/data/settings/cline_mcp_settings.json` (`--global`).
- **cli:** Added the `dsh` (and `deepseek` alias) client preset to `brud connect`, configuring DeepSeek Harness MCP client entries in `harness.yaml` (workspace) or `~/.dsh/config.yaml` (`--global`).
- **cli:** Added the `hermes` client preset to `brud connect`, configuring Hermes Agent MCP servers in YAML under `mcp_servers:` for project (`config.yaml` / `.hermes/config.yaml`) and global (`--global`) setups.
- **cli:** Added the `kilo` client preset to `brud connect`, supporting Kilo Code project (`kilo.json`, `kilo.jsonc`, or `.kilo/kilo.json`) and global (`--global`) configurations.
- **cli:** Added the `zed` client preset to `brud connect`, configuring Zed Editor MCP servers under `context_servers` in `.zed/settings.json` (workspace) or platform-specific `settings.json` (`--global`).
### Fixed
- **cli:** Added JSONC comment/trailing-comma tolerance and a `--force` flag to `brud connect` so existing editor configs with comments can be updated and conflicting entries can be intentionally overwritten with a `.bak` backup.
- **cli:** Fixed package.json to include docs in published tarball for documentation shipping.
