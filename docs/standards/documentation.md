# Documentation Standard

## Purpose
This standard defines how BrudOS documents its packages, so that a builder or an AI agent can install, connect, and use any package from its docs alone.

## Audiences
The BrudOS ecosystem separates three distinct roles:

1. **BrudOS Developers (The Foundation):** Engineers and contributors building, maintaining, and releasing the core platform, runtime, protocols, and tooling.
2. **BrudOS Builders:** Developers and teams building applications on top of BrudOS, or authoring ecosystem Participants for others to use, plus AI agents working in those applications.
3. **End Users:** The customers and operators using a Builder's product. BrudOS does not own end users; the Builder owns the user relationship, trust, and user-facing documentation.

## Scope
Every package with user-facing behavior must have documentation that follows this standard.

## Required pages
Each package has a `docs/` folder with these pages. If a page does not apply, the page exists and says "Not applicable," with a reason.

- `README.md`: what the package is, who it is for, and what it cannot do yet.
- `install.md`: prerequisites, installation, and a check that the install worked.
- `usage.md`: each main task, with a runnable example and the expected output.
- `reference.md`: every public name (command, tool, function, option), with its arguments, return values, and errors.
- `config-and-security.md`: settings, secrets, and where each value is stored.
- `troubleshooting.md`: real error messages, each with its fix.
- `limits.md`: scope, and what is not supported yet.
- `for-agents.md`: preconditions, ordered steps, the expected output of each step, and the action for each error.

## Page rules
- Every page starts with a metadata block: `package`, `version` (the released version the page describes), `status` (`stable`, `beta`, or `planned`), and `source` (the code files the page is based on).
- Every fact comes from code, tests, or real command output.
- Every command runs as written. Its output is copied from a real run. If a command cannot be run in the check, the page says so and gives the reason.
- Behavior that is not released is marked `planned`. It is never described as current.
- Language is plain. Use short sentences. Define each term once. Do not use internal project terms in user docs.

## Locations

### Documentation Split
Repository documentation is divided into two distinct surfaces by audience:

- **`docs/` (Developer's Workshop):** Internal governance, architectural invariants, engineering standards, release runbooks, and contributor workflows for BrudOS Developers. These live outside the package documentation standard.
- **`docs-next/` (Builder's Manual):** Public, versioned guides, conceptual overviews, tutorials, and package documentation authoring targets for BrudOS Builders.

### Package Sync
- The package copy in `packages/<name>/docs/` is the authoring source for its version.
- The central copy in `docs-next/` is generated from the package copy. Its folder name follows the numbering in `docs-next/`.
- The two copies must match. A check fails the build when they differ.
- Each package README links to its central docs.

## Versions
- Central docs show the version each page describes.
- Every released version stays readable in the central docs. Older versions are never removed.
- A page for a version that is no longer supported is marked `status: stable` with a notice that a newer version exists.

## Quality checks before release
- The package tarball includes `docs/`. Check with a dry-run pack.
- All links resolve, including links to central docs.
- Every command example is run, or marked as manual with a reason.
- A reader with no prior context completes `install.md` and one task from `usage.md` using only the docs. Anything it gets wrong is fixed in the docs.
- The author is not the only reviewer. A second person checks the page against this standard.

## Release rules
- **Atomic Code & Docs Invariant:** Every PR that adds new features (`Added`), changes public behavior (`Changed`), or introduces breaking changes (`breaking: true`) in a package MUST include the corresponding documentation update in `packages/<name>/docs/` (and its mirrored `docs-next/` copy via `npm run docs:sync`) within that same PR. No separate "docs later" PRs are allowed.
- A release that changes user-facing behavior includes the matching docs change in the same release.
- Release notes link to the docs for that version.
- A public name that is removed stays in the docs for one more release, marked "removed in" with the version.

## Ownership
- The maintainer of a package owns its docs.
- Reviews check each page against this standard. A page that does not meet it is not merged.

## Exceptions
An exception needs a written reason in the pull request and an approval from the maintainer.
