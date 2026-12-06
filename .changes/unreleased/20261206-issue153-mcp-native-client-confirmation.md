---
group: mcp
component: mcp
type: Fixed
bump: patch
issue: 153
pr: 0
breaking: false
---

Replaced blocking server-side elicitation on `risk: "ask"` tools with native client confirmation annotations and description prompts, so clients without elicitation support can invoke them.

### Changelog

Removed the `input_required` round trip from `tools/call` and execute `ask` tools through the standard routing pipeline with `decision: 'ask'` activity entries. `tools/list` now prefixes `ask` tool descriptions with the `ASK_CONFIRMATION_PREFIX` guidance and publishes `{ readOnlyHint: false, destructiveHint: true }`, while `allow` and `block` behavior is unchanged.
