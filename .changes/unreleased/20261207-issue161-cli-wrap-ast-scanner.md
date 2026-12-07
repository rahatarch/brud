---
group: cli
component: cli
type: Added
bump: minor
issue: 161
pr: 0
breaking: false
---

Added the AST extraction engine for `brud wrap`, using the official TypeScript parser to discover exported operations, preserve parameter bindings, and derive JSON Schemas.

### Changelog

Added `packages/cli/src/commands/wrap/astScanner.ts`, implementing export discovery and signature extraction over `ts.createSourceFile`: exported functions, arrow and function expressions, public class methods, named export lists, default exports, and CommonJS exports. It preserves `required`, `optional`, `defaulted`, and `variadic` bindings, maps local types to JSON Schema draft-07 in `schema.ts`, maps unresolved imported types to `{ "type": "object", "additionalProperties": true }`, unifies compatible overloads, records unrepresentable overloads and dynamic exports as diagnostics, and sanitizes JSDoc descriptions in `sanitize.ts`. `typescript` is now a dependency of `@brud/cli`.
