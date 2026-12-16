---
group: agent
component: agent
type: Added
bump: minor
issue: 202
pr: 203
breaking: false
---

Added `brud_check`, `brud_doctor`, `brud_call`, and `brud_connect` to `@brud/agent`: each spawns the Brud CLI with `--json` and returns its structured result so an AI client can verify a composition, route a Brud document, and register the MCP server in its client.

### Changelog

Added `packages/agent/src/verify.ts` with `runBrudCheck`, `runBrudDoctor`, `runBrudCall`, and `runBrudConnect`, built on the shared `brud-cli.ts` runner. `brud_check` and `brud_doctor` resolve a project directory or composition file, spawn `brud check` / `brud doctor <config> --json` (forwarding repeated `--option` and doctor `--home`), and return `{ ok, target, configPath, findings, cliExitCode? }`; findings stay intact when the CLI exits 1, while non-JSON failures surface stderr as `CHECK_FAILED` / `DOCTOR_FAILED` and malformed output returns `CHECK_OUTPUT_INVALID` / `DOCTOR_OUTPUT_INVALID`. `brud_call` spawns `brud call <text> --json` or `brud call --file <file> --json` with the confirmed flags (`config`, `state`, `daemon`, `tier`, `home`, repeated `cap` and `option`), returns the route result plus exit metadata, and treats route failure (`ok: false`) as structured output; missing text/file returns `CALL_TEXT_REQUIRED`. `brud_connect` spawns `brud connect <client> --json` with the confirmed flags (`global`, `force`, `home`, `name`, `config-file`, `url`, `token-file`, `config`), validates the client preset list, and returns the client's JSON (`client`, `mode`, `serverName`, `configPath`, optional `url`/`envVar`/`tokenFile`/`backupPath`); CLI failures surface stderr as `CONNECT_FAILED`. All four return `CLI_NOT_FOUND` when the CLI cannot be spawned. Registered the four tools on the MCP server (eleven tools total) with argument validation, exported the functions and types, added unit and MCP dispatch tests, and documented the tools.
