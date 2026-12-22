---
package: "@brud/filesystem"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# Using `@brud/filesystem`

## 1. Boot in a BrudOS Composition

Register `@brud/workspace` for the root and `@brud/filesystem` as an official participant:

```json
{
  "services": [
    { "package": "@brud/workspace", "official": true, "options": { "workspace.path": "/srv/my-project" } },
    { "package": "@brud/filesystem", "official": true }
  ]
}
```

Or pass the root directly without `@brud/workspace` using the `filesystem.root` boot option.

## 2. Resolve `brud.filesystem@1`

Resolve inside a call chain with the capability your caller declared:

```ts
const fs = registry.resolve<BrudFileSystem>('brud.filesystem');
if (!fs) {
  throw new Error('brud.filesystem is not available');
}

await fs.writeAtomic('src/hello.ts', 'export const hello = true;\n');
const text = await fs.readText('src/hello.ts');
const entries = await fs.readDirectory('src');
```

A caller with `fs:write` receives the writer handle. A caller with only `fs:read` receives a `ReadOnlyFacade` whose mutations throw `READ_ONLY_VIOLATION`. A caller with neither capability receives `null`.

## 3. Subscribe to Mutation Events

`brud.filesystem.journal` admits callers with `official: true`:

```ts
const journal = registry.resolve<{ subscribe(listener: (event: FileMutationEvent) => void): () => void }>(
  'brud.filesystem.journal',
);
const unsubscribe = journal?.subscribe((event) => {
  console.log(event.operation, event.phase, event.path);
});
```

## 4. Projections

- `new ReadOnlyFacade(fs)` serves only read methods.
- `new ScopedPartitionFacade(fs, 'docs')` confines every relative path to `docs/`; pass `{ readOnly: true }` to reject mutations with `INPUT.READ_ONLY_PROJECTION`.
