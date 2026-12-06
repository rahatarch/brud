---
group: core
component: kernel
type: Fixed
bump: patch
issue: 147
pr: 0
breaking: false
---

Hardened path normalization and command scanning across the workspace, filesystem, history, validation, and search/structure/reader surfaces so a long caller-supplied path or command string can no longer stall the event loop.

### Changelog

Replaced every regular expression that backtracked on caller-supplied text with a single-pass scan, keeping each result byte-for-byte identical:

- `packages/participants/workspace/src/participant.ts`, `packages/plugins/Search/src/fileSearch.ts`, `packages/plugins/Structure/src/pathUtils.ts`, `packages/plugins/Reader/src/readEngine.ts`, `packages/services/BrudFileSystem/operations/shared/staging.ts`, and `packages/services/UniversalHistory/unified/service/targets.ts` scan back from the end of the string to trim trailing separators, instead of running `/[\\/]+$/` or `/\/+$/` over it.
- `packages/plugins/Structure/src/pathUtils.ts` trims leading and trailing slashes with one two-ended scan, replacing `/^\/+|\/+$/gu`.
- `packages/services/ValidationService/engine/pathLexicon.ts` exposes `trimTrailingDotsAndSpaces()` in place of the `WINDOWS_TRAILING_DOTS_OR_SPACES_PATTERN` regex, which backed both Windows segment rules.
- `packages/services/ValidationService/engine/commandPatterns.ts` replaces the `\s*(?:…)\s*` segment splitter with `splitOnOperators()`, and the `(?:NAME=.*?\s+)*` wrapper prefix with `stripWrapperPrefix()`. The prefix scan reproduces the old lazy-dot reachability — including a value that spans later tokens and a value that stops at a line terminator — with a right-to-left pass over the segment.
- `packages/services/ValidationService/engine/CommandScannerEngine.ts` reuses both scanners for `cd` chain evaluation instead of its own pattern copies.
- `packages/services/ValidationService/__tests__/jsonSchema.test.ts` assembles its deliberately hostile corpus from fragments so the safety screen's own fixtures are not read as live patterns.

Behaviour is covered by new equivalence and stress suites in `@brud/workspace`, `@brud/plugin-search`, `@brud/plugin-structure`, `@brud/plugin-reader`, `@brud/filesystem`, `@brud/history`, and `@brud/validation`, which assert identical outputs on boundary inputs and sub-2 ms execution on adversarial inputs of 10,000 characters or more.
