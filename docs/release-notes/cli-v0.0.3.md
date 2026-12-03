# Brud CLI 0.0.3

## Summary
This release of the Brud CLI adds `brud mcp` and `brud connect` so you can expose a BrudOS app to local AI clients and write their MCP configuration files from one command. It also bundles `@brud/mcp` as a direct dependency and prevents `brud connect` from writing client configs when run outside a BrudOS app folder.

## Changes
### Added
- **cli:** Added `brud mcp` to start the local `@brud/mcp` bridge (stdio or Streamable HTTP) and rotate the local HTTP bearer token with `--rotate-token`.
- **cli:** Added `brud connect <client>` to write MCP configuration for `claude` (Claude Desktop), `claude-code`, `cursor`, and `windsurf`. Windsurf support is not yet verified; treat it as experimental.

### Changed
- **cli:** Added `@brud/mcp` `0.0.1` as a direct dependency of `@brud/cli` so MCP commands work out of the box after installing the CLI.

### Fixed
- **cli:** `brud connect` now checks for `brud.config.json` or `brud.mcp.json` first and exits with code 1 and a clear message (`No BrudOS app found in this folder. Run \`npx -y @brud/cli init\` to create one, then run connect again.`) instead of writing client configuration in an empty folder.

### Security
- **cli:** When connecting Claude Desktop over HTTP, `brud connect` keeps the access token in a local owner-only token file instead of writing the secret into Claude Desktop's config file.
- **cli:** For `claude-code`, `cursor`, and `windsurf`, `brud connect` writes a reference to the `BRUD_MCP_TOKEN` environment variable instead of the token itself. Set that variable before starting the client.
