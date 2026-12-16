---
group: cli
component: cli
type: Fixed
bump: minor
issue: 200
pr: 201
breaking: true
---

Fixed `brud wrap` so generated participants are runnable under plain Node: emitted files now contain strict JavaScript, and `.ts` sources compile to `.participant.js` that the composition references.

### Changelog

`packages/cli/src/commands/wrap/emitter.ts` now emits participant source and transpiles it with TypeScript (`ts.transpileModule`): ESM targets keep `import`/`export` and dynamic `import()`, while `.cjs` artifacts are compiled to CommonJS. `defineParticipant` is loaded through a dynamic import inside `createService`, which avoids a `require(esm)` race when the kernel loads participants concurrently and lets the kernel await the returned descriptor. The host import now points at the source unit's real filename instead of rewriting `.ts` to `.js`, so it resolves under Node's type stripping as well as under `tsx`. `topology.ts` maps `.ts` sources to a `.participant.js` artifact, so generation ids, manifests, and composition paths all reference `.js`. `cache.ts` includes the emitter format in the compiler fingerprint so stale cached TypeScript artifacts are recompiled. The emitter test now parses emitted output as JavaScript, and a new end-to-end test runs `node --check` on `.js`, `.mjs`, `.cjs`, and `.ts` artifacts and boots the composition under plain Node.

### Migration

Re-run `brud wrap <target>` so the composition points at the new `.participant.js` artifacts, and remove any stale `*.participant.ts` files left under `brudos/`. The wrap cache invalidates itself automatically.
