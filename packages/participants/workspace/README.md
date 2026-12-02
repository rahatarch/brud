# `@brud/workspace`

**Simple, single-source workspace path configuration for BrudOS apps.**

`@brud/workspace` lets you configure your project's root folder once when starting BrudOS, so your app and its connected tools always know which folder they are allowed to work in.

---

## What it does

- **One source of truth:** Set your project folder once via `workspace.path` (or `workspace.root`).
- **Shared safely:** Other tools and extensions can ask `@brud/workspace` for the active project folder without needing full startup configuration access.
- **Zero external dependencies:** Lightweight and standalone.

## Setup

The host (whoever starts the kernel) must pass `'workspace.path'` when booting BrudOS:

```js
await bootKernel(configPath, {
  options: { 'workspace.path': '/path/to/your/project' },
});
```

## Documentation

- **[Developer Documentation](docs/README.md)** — Setup, full API reference, and AI assistant guide.

## Testing

```bash
npm run test --workspace @brud/workspace
```
