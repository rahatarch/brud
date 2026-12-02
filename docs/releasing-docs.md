# Releasing Versioned BrudOS Docs

BrudOS documentation (`docs-next/`) is published as a versioned zip bundle (`brud-docs.zip`) on GitHub Releases:

- **Versioned URL (permanent):** `https://github.com/rahatarch/brud/releases/download/docs-v<version>/brud-docs.zip`
- **Latest URL (used in `README.md`):** `https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip`

Whenever a `docs-v<version>` release is published, `docs-latest` is automatically updated to match it, while all older `docs-v*` releases remain permanently available.

## Release Steps

1. **Write release notes** at `docs/release-notes/docs-v<version>.md` (for example, `docs/release-notes/docs-v0.0.2.md`), commit, and push to `main`.
2. **Verify** the release is ready:

```bash
npm run release:docs:verify -- 0.0.2
```

3. **Tag and push** to trigger [`.github/workflows/docs-release.yml`](../.github/workflows/docs-release.yml):

```bash
npm run release:docs:tag -- 0.0.2 --push
```

## Quick Manual `docs-latest` Update

To update only `docs-latest` directly from your terminal without creating a new versioned tag:

```bash
npm run release:docs
```
