---
group: cli
component: cli
type: Fixed
bump: patch
issue: 173
pr: 0
breaking: false
---

Fixed where `brud wrap` writes its output, made repeated curation fast by caching the code graph, and improved the curated shortlist.

### Changelog

`brud wrap` now writes `brudos/`, `brud.config.json`, `brud.mcp.json` and `brud-curate.json` beside the current working directory instead of inside the target, and emitted participants import their host unit by the correct relative path from the new location. The code graph is cached at `<target>/.brud/graphify-out/graph.json`, so a second `--curate` reads it and finishes in about a second instead of rebuilding. Curation caps operations per file at five and ranks by symbol-level god nodes where available, discovery skips test, spec, `__mocks__`, `migrations`, `playwright`, `e2e` and page-model units, and the MCP risk heuristic treats balance and predicate names as reads.
