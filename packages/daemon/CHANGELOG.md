# Changelog

## [0.1.2] - 2026-12-05

### Added
- **daemon:** Added `compositionOverride` to `CreateDaemonOptions` and a `--composition <path>` daemon CLI flag. When the home has no operator config, the daemon synthesizes one with empty fixed options, no client-settable fields, and no capabilities for any principal. `spawnDaemon` forwards the composition path, captures child `stderr`, fails fast on a non-zero child exit with the captured output, and defaults to a 10-second startup timeout.
- **sdk:** Added schema-driven parameter auto-casting in defineParticipant dispatch wrapper based on kind operation input.properties.

## [0.1.1] - 2026-12-04

### Fixed
- **daemon:** Accepted same-user client connections on local Unix sockets and Windows named pipes so user-owned bridges can connect without matching parent PIDs. (#57)
