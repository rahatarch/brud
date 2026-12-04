# Changelog

## [0.1.0] - 2026-12-04

### Fixed
- **db:** Shipped the official 0.1.0 release for @brud/db, including full 8-page production documentation suite, docs-next integration, and tarball docs packaging. (#47)

All notable changes to `@brud/db` are documented in this file.

## [0.0.2] - 2026-12-02

### Added
- Developer documentation (`docs/`), AI assistant guide, and public benchmark report (`BENCHMARKS.md`).
- Hardening and security edge-case test suites (43 passing tests total).

### Changed
- Refactored `FileDriver` to store one file per key (`0600` file permissions, `0700` directories) for faster writes and clean out-of-space handling.
- Added per-key locking to `update()` so concurrent updates never overwrite each other.
- Fixed build output layout (`dist/index.js`) and added `LICENSE` and `repository` metadata.

### Security
- Removed the anonymous caller fallback; a verified caller identity is now required.
- Removed the hardcoded fallback encryption key; an explicit key is now required.
- Sanitized decryption error messages so no secret or key material is leaked.

## [0.0.1] - 2026-12-02

### Added
- Initial release of `@brud/db` with `Memory`, `File`, and `SQLite` storage options and encrypted secrets storage.
