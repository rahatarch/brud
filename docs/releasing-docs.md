# Publish the Latest BrudOS Docs Bundle

The `README.md` Quick Start points AI agents to a single downloadable archive of `docs-next/`:

```text
https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip
```

## Automatic Updates (Recommended)

The GitHub Actions workflow [`.github/workflows/docs-release.yml`](../../.github/workflows/docs-release.yml) automatically packages `docs-next/` into `brud-docs.zip` and updates the `docs-latest` release whenever any file under `docs-next/**` is pushed to `main`.

You can also trigger it manually from the **Actions** tab on GitHub by running **Publish Docs Bundle** (`workflow_dispatch`).

## One-Command Manual Release

If you need to update `docs-latest` directly from your terminal, run:

```bash
npm run release:docs
```

It checks for `zip` and `gh`, packages `docs-next/`, and creates or updates the `docs-latest` release automatically.
