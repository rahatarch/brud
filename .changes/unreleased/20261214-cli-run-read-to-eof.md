---
group: cli
component: cli
type: Changed
bump: minor
issue: 184
pr: 0
breaking: false
---

`brud run` now reads one Brud document from stdin to end of input and routes it once, so a protected parameter body that contains `[/BRUD]` is delivered intact instead of being truncated.

### Changelog

Replaced the line splitter that ended a document at the first `[/BRUD]` line with a single read-to-end-of-input pass. `brud run` routes one document per invocation; the Parser ignores text after the wrapper. Ctrl+C still stops the read without routing a partial document.
