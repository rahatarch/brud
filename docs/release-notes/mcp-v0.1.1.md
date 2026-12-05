# Brud MCP 0.1.1

Bump type: MINOR

## Summary
@brud/mcp 0.1.1 makes the MCP bridge easier to run and lighter to install. Builders can now start the background daemon automatically when a brud.config.json is present, install the stdio and HTTP bridges without pulling in the kernel runtime, and present client-facing tools, dashboards, and errors under their own product branding.

## Changes
### Added
- **mcp:** Made `brud-mcp` start the background daemon on demand when `brud.config.json` is available, so builders no longer need a separate daemon terminal.
### Changed
- **mcp:** Made `@brud/mcp` lighter to install: the `@brud/kernel` runtime is now an optional peer dependency, needed only when an app runs the kernel in-process through `serveMcp` or `serveMcpHttp`. The stdio daemon bridge and the HTTP relay install and run without any kernel package.
### Fixed
- **mcp:** White-labeled client-facing tool descriptions, dashboard titles, and error messages so operations appear natively as the host application's own features.
