---
package: "@brud/agent"
version: "0.1.0"
status: beta
source: src/brud-init.ts
---

# Troubleshooting

## `CLI_NOT_FOUND`

The agent could not run `brud`. Put the Brud CLI on `PATH`, or set `BRUD_CLI_PATH` to its `dist/cli.js`.

## `PROJECT_NOT_EMPTY`

`path` exists, has entries, and is not a project made by `brud init`. Choose a new or empty directory. Do not delete the user's files.

## `INIT_EXISTS`

`brud init` found files it will not overwrite. Check whether the directory is already initialized; if it is, call `brud_init` again to get the clean `alreadyInitialized` result.

## `needsFinish: true`

The kernel is not installed in the project, so `brud.config.json` was not written. Run `npm install` in the project, then `brud init --finish`.

## `UNSUPPORTED_PACKAGE_MANAGER`

Only npm is supported. Retry without `packageManager`, or with `packageManager: "npm"`.

## `MUTUALLY_EXCLUSIVE` / `LANGUAGE_REQUIRES_GUEST`

Set either `kind` or `guest`. Use `language` only with `guest: true`.

## `INVALID_NAME`

The folder base name normalizes to an empty participant name. Use a directory whose name contains letters or digits.
