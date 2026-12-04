# Changelog

## [0.1.0] - 2026-12-04

### Added
- **mcp:** Added in-chat human confirmation via MCP Multi Round-Trip Requests (MRTR) for ask-risk tools and real-time activity dashboard. (#67)
- **mcp:** Added BRUD_MCP_BOOT_VALUES environment file support so @brud/mcp forwards startup options when booting the kernel through @brud/daemon. (#55)
- **mcp:** Enforced M2 safe writes with allow/ask/block risk levels, injection-token rejection, maxOperations: 1 routing, and private refusal messages. (#53)
### Fixed
- **mcp:** Included package docs/ in the published tarball files list for @brud/mcp.
