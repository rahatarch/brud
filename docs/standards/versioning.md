# Versioning Standard

## Scope
A release group is a set of packages that are built, tested, and published as one unit. Packages in a release group share one version. The release doc for that group names its members.
A package outside any release group has its own version.

## Version format
Versions follow `MAJOR.MINOR.PATCH`.

- PATCH: a fix that changes no behavior users rely on. Documentation-only changes also use PATCH.
- MINOR: a new command, option, or feature. Existing behavior keeps working.
- MAJOR: a change that breaks existing use. Reserved for stable packages.

When a position increases, the positions to its right reset to 0.

## Pre-stable packages (0.x.y)
While a package is below 1.0.0, a MINOR change may break existing use. Each such release must state the break in its release notes.

## First release
- Use 0.0.x only for experiments that may be discarded.
- Use 0.1.0 for any package meant for users to install.

## Dependencies
A package that depends on another package must state its version range. Exact pins must be stated as exact, and the reason must be recorded in the package's release notes.

## Tags and release notes
- Each release pipeline defines its tag prefix in its release doc. A tag must match that prefix.
- Every release has release notes that state the bump type (PATCH, MINOR, or MAJOR) and any breaking change.

## Decisions
The package maintainer chooses the version bump. The reviewer checks it against this standard before release.
