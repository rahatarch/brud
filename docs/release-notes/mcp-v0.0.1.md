# Brud MCP 0.0.1

## Summary
This is the first release of `@brud/mcp`, a local Model Context Protocol bridge that lets AI clients discover and call operations exposed by a running BrudOS app. App owners control which operations are visible and how risky each one is through `brud.mcp.json`, while the AI client's own permission prompt handles human confirmation for write actions.

## Changes
### Added
- **mcp:** Added the `brud-mcp` command and programmatic server (`createBrudMcpServer`, `serveMcpHttp`, `startStdioHttpRelay`) to expose BrudOS app operations to AI clients over stdio or local Streamable HTTP.
- **mcp:** Added owner-configured `allow`, `ask`, and `block` risk levels in `brud.mcp.json` so read operations run directly, write operations prompt in the AI client, and blocked operations stay hidden from tool listings and are refused on the server.
- **mcp:** Added support for operations without a declared input schema so they still accept arguments while warning the app owner to add a schema.
- **mcp:** Added a local read-only activity log panel on `127.0.0.1` instead of server-side approval queues or approval links.

### Security
- **mcp:** Added owner-set user identity for apps that turn it on in code: when enabled, AI clients cannot act as another user. The `brud-mcp` and `brud mcp` commands do not turn it on by default. The bridge rejects raw newlines and Brud control tokens in tool arguments, and HTTP connections require an access token and a same-machine origin.
