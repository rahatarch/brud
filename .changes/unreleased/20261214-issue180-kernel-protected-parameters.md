---
group: core
component: kernel
type: Added
bump: minor
issue: 180
pr: 0
breaking: false
---

A kind can now mark a parameter in its operation input schema with `protected: true`. The kernel then requires that parameter in the `{name}` … `{/name}` block form and keeps its body literal, while the operation's other parameters stay one-line.

### Changelog

- `packages/kernel/src/contracts/protectedParameters.ts` reads `protected: true` from the top-level properties of an operation's `input` schema, and refuses a root-level mark, a non-boolean mark, or a schema too large to inspect.
- Manifest admission refuses those two malformed marks instead of ignoring them (`src/contracts/manifest.ts`).
- `BrudParseOptions.resolveProtected` carries the resolved names into `scanBrudDocument`; the Parser itself still reads no schema, and an absent resolver keeps every brace region opaque.
- The Router builds the protected-name map for each `(kind, operation)` at registration and passes it to the Parser on every `route`.
- `@brud/sdk` leaves a protected parameter as the literal string it received, instead of casting it by its declared type.
- `@brud/mcp` serializes a protected parameter as a `{name}` block and returns its body undecoded; newlines and Brud-like tokens are allowed in the body, and only the block's own closing tag is refused.
- The JSON Schema validator is unchanged: it still accepts `protected` as a non-validating annotation.
- Tests cover the reader and both admission refusals, the per-operation form rules on the real parser, the Router's per-(kind, operation) map on a real registration, the SDK cast path, the MCP serializer and decoder with a serializer-to-parser round trip, documented examples, and the bounds that keep the annotation walk and the operation count finite.
