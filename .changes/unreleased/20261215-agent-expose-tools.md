---
group: agent
component: agent
type: Added
bump: minor
issue: 192
pr: 193
breaking: false
---

Added the expose-phase tools to `@brud/agent`: `brud_wrap` turns the saved `expose` judgments into the CLI's allow-list and runs `brud wrap --mcp`, and `brud_list_exposed` reports what the written `brud.mcp.json` and composition actually expose.

### Changelog

Added `packages/agent/src/expose.ts` with `runBrudWrap` and `runBrudListExposed`. `brud_wrap` reads `.brudos/judgments.json`, keeps `decision: "expose"` entries, derives each `kind.operation` key from the file stem the way the wrap compiler does, writes `.brudos/wrap-allow-list.json` as a plain JSON array, and runs `brud wrap . --mcp --allow-list <file> --json` with the project as cwd. No expose decisions returns `noOp: true` without running the CLI; CLI failures are surfaced as `WRAP_FAILED`. `brud_list_exposed` is read-only: it reads `brud.mcp.json` and `brud.config.json` and reports each risk key with its derived MCP tool name, risk level, exposed flag, default risk, hide/expose policy, and the composition services. Added `packages/agent/src/brud-cli.ts` for the shared spawn pattern, registered both tools on the MCP server, and added tests plus documentation.
