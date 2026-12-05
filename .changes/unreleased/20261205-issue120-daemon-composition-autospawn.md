---
group: core
component: daemon
type: Added
bump: minor
issue: 120
pr: 0
breaking: false
---

Allowed the daemon to start from an empty home with an explicit `--composition` path, so a cold environment no longer needs a pre-written `daemon.json`.

### Changelog

Added `compositionOverride` to `CreateDaemonOptions` and a `--composition <path>` daemon CLI flag. When the home has no operator config, the daemon synthesizes one with empty fixed options, no client-settable fields, and no capabilities for any principal. `spawnDaemon` forwards the composition path, captures child `stderr`, fails fast on a non-zero child exit with the captured output, and defaults to a 10-second startup timeout.
