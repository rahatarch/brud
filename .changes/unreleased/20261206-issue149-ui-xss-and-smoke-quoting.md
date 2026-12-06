---
group: core
component: ui
type: Fixed
bump: patch
issue: 149
pr: 0
breaking: false
---

Validated the webview logo source before rendering it and completed shell argument quoting in both release smoke scripts, so an untrusted image URL and a backslash in an argument can no longer change what loads or what runs.

### Changelog

`packages/ui/src/App.tsx` resolves the `data-image-uri` attribute through `safeLogoSource()`, which accepts a relative path or an HTTP(S)/webview-resource URL and falls back to the bundled icon for every other scheme. A `javascript:` or `data:text/html` value can no longer reach the `src` attribute.

`scripts/release-cli/smoke.mjs` and `scripts/release-mcp/smoke.mjs` replace the single-line quote helper with `quotePosix()` and `quoteWindows()`. The POSIX form keeps the `'\''` idiom for an embedded single quote. The Windows form follows the C runtime argument rules: a double quote is written as `\"`, and a run of backslashes before a quote or at the end of the value is doubled, while backslashes anywhere else stay single, so an ordinary Windows path still resolves.
