---
group: core
component: kernel
type: Fixed
bump: patch
issue: 0
pr: 0
breaking: false
---

Fixed a parse truncation when a protected parameter body contains `[/BRUD]`: the
kernel now closes the wrapper only when no protected region is open, so the full
body is delivered.

### Changelog

`scanBrudDocument` now runs a single state-machine pass that reads each
`[CALL kind name]` header, resolves protected names for `(kind, name)` before
the body, tracks the open protected region, and treats `[/BRUD]` as the wrapper
close only outside an open region. `extractWrapper` stays exported as a
best-effort first-close helper with a documented divergence from the live parser.
