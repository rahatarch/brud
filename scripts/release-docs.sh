#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

if ! command -v zip >/dev/null 2>&1; then
  echo "Error: 'zip' is required but not installed." >&2
  exit 1
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: 'gh' (GitHub CLI) is required but not installed." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
TMP_ZIP="$TMP_DIR/brud-docs.zip"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Packaging docs-next/..."
zip -rq "$TMP_ZIP" docs-next/

echo "Publishing to docs-latest release..."
if gh release view docs-latest >/dev/null 2>&1; then
  gh release upload docs-latest "$TMP_ZIP#brud-docs.zip" --clobber
else
  gh release create docs-latest "$TMP_ZIP#brud-docs.zip" \
    --title "BrudOS Docs (Latest)" \
    --notes "Latest documentation bundle (docs-next/)." \
    --latest=false
fi

echo "Done: https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip"
