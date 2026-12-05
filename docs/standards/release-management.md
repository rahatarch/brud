# Release Management Standard

The single standard governing change tracking, release preparation, and release lifecycle across BrudOS.

**Core principle:** Every change is recorded. Every release is validated. Every artifact is traceable. Every published version is accountable.

Related standards:
- Versioning rules: [`versioning.md`](versioning.md)
- GitHub Release format and notes: [`github-releases.md`](github-releases.md)
- Core release pipeline: [`releasing.md`](releasing.md)
- CLI release pipeline: [`releasing-cli.md`](releasing-cli.md)
- Participant release pipeline: [`releasing-participants.md`](releasing-participants.md)
- Issues and Pull Requests: [`issues.md`](issues.md), [`pull-requests.md`](pull-requests.md)

---

## 1. Purpose & Scope

All changes in this repository follow the governance lifecycle:

```text
Issue -> Branch -> Pull Request -> Review -> CI -> Merge -> Release
```

- **No direct commits to `main`.** Every change—code, crate, build, workflow, or documentation—must be made on a dedicated branch and merged through a Pull Request after CI passes.
- **Accountable ownership.** Every release has an accountable maintainer and reviewer.
- **Independent release groups.** Release pipelines are isolated by group so releasing one target never blocks or consumes pending changes belonging to another:

| Release Group | `group` key | Members | Tag Pattern | Versioning | Pipeline / Workflow | GitHub Environment | Notes Location |
|:--|:--|:--|:--|:--|:--|:--|:--|
| **Core** | `core` | `@brud/protocol`, `@brud/kernel`, `@brud/sdk`, `@brud/daemon`, `brud-sdk`, `brud-daemon-client` | `v<version>` | Lockstep semver | [`releasing.md`](releasing.md) (`scripts/release/`, [`.github/workflows/release.yml`](../../.github/workflows/release.yml)) | `release` | `docs/release-notes/v<version>.md` (`# BrudOS <version>`) |
| **CLI** | `cli` | `@brud/cli` | `cli-v<version>` | Independent semver | [`releasing-cli.md`](releasing-cli.md) (`scripts/release-cli/`, [`.github/workflows/release-cli.yml`](../../.github/workflows/release-cli.yml)) | `release-cli` (`--latest=false`) | `docs/release-notes/cli-v<version>.md` |
| **MCP** | `mcp` | `@brud/mcp` | `mcp-v<version>` | Independent semver | [`scripts/release-mcp/`](../../scripts/release-mcp/) & [`.github/workflows/release-mcp.yml`](../../.github/workflows/release-mcp.yml) | `release-mcp` (`--latest=false`) | `docs/release-notes/mcp-v<version>.md` (first line `# Brud MCP <version>`) |
| **Participants** | `<participant-name>` | Individual `@brud/<name>` packages (e.g., `db`, `workspace`) | `<name>@<version>` | Independent semver | [`releasing-participants.md`](releasing-participants.md) (`scripts/release-participant/`, [`.github/workflows/release-participant.yml`](../../.github/workflows/release-participant.yml)) | `release-participant` (`--latest=false`) | `docs/release-notes/<name>@<version>.md` |

---

## 2. The Native BrudOS Change Fragment Standard

BrudOS tracks upcoming release changes using **Change Fragments** stored as standalone Markdown files in `.changes/unreleased/`. Each Pull Request that introduces a releasable change adds its own fragment file using `npm run change`, eliminating merge conflicts on shared `CHANGELOG.md` or release-notes files.

### 2.1 Directory Structure

```text
.changes/
├── unreleased/
│   └── 20261204-pr142-kernel-manifest-validation.md
└── archive/
    ├── v0.1.0/
    │   └── ...
    ├── cli-v0.0.3/
    │   └── ...
    ├── mcp-v0.0.1/
    │   └── ...
    └── db@0.0.3/
        └── ...
```

- **`.changes/unreleased/`**: Pending change fragments not yet included in a published release.
- **`.changes/archive/<tag>/`**: Consumed fragments moved during release preparation for `<tag>`.

### 2.2 File Naming Convention

Fragment filenames must be unique, lowercase, and kebab-case:

```text
<YYYYMMDD>-pr<number>-<component>-<short-kebab-summary>.md
```

If the PR number is not yet known when authoring locally, use the linked issue number (`issue<number>`) or a short unique slug:

```text
<YYYYMMDD>-issue<number>-<component>-<short-kebab-summary>.md
```

Examples:
- `20261204-pr142-kernel-manifest-validation.md`
- `20261204-issue88-rust-sdk-host-abi.md`

### 2.3 Frontmatter Schema (Required)

Every fragment must begin with a valid YAML frontmatter block containing all required fields:

```yaml
---
group: core
component: kernel
type: Fixed
bump: patch
issue: 88
pr: 142
breaking: false
---
```

| Field | Type | Allowed Values / Rules |
|:--|:--|:--|
| `group` | string | Required. `core`, `cli`, `mcp`, or the participant short name `<participant-name>` (e.g., `db`, `workspace`). |
| `component` | string | Required. Lowercase published package or crate name (e.g., `kernel`, `sdk`, `daemon`, `protocol`, `rust-sdk`, `brud-daemon-client`, `cli`, `mcp`, `db`, `workspace`). Internal pseudo-components (`scripts`, `ci`, `repo`, `workflow`, `internal`, `tooling`) are forbidden. |
| `type` | string | Required. Keep a Changelog category: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, or `Security`. |
| `bump` | string | Required. Semver bump level per [`versioning.md`](versioning.md): `patch`, `minor`, or `major`. |
| `issue` | integer \| `null` | Required. Linked GitHub Issue number (e.g., `88`), or `null` only when the PR is exempt from requiring an issue. |
| `pr` | integer | Required. GitHub Pull Request number (e.g., `142`). |
| `breaking` | boolean | Required. `true` if existing behavior, APIs, or wire contracts break; otherwise `false`. |

Bump consistency rules:
- When `breaking: true` on a `1.x+` package/group, `bump` must be `major`.
- When `breaking: true` on a pre-stable (`0.x.y`) package/group, `bump` must be at least `minor` (per [`versioning.md`](versioning.md)).

### 2.4 Body Specification

The Markdown body after the frontmatter supports two tiers of release communication plus optional migration instructions:

1. **User-facing summary (required, top-level body before any heading):** A concise, past-tense, user-facing description of what changed and why it matters to Builders (compiled into `docs/release-notes/<target>.md`, matching [`github-releases.md`](github-releases.md)). Do not paste raw commit messages or internal task numbers.
2. **Technical changelog (`### Changelog`, optional):** A technical description of what actually changed in code, internals, or APIs for maintainers (compiled into package `CHANGELOG.md` files). If `### Changelog` is omitted or left empty, `CHANGELOG.md` falls back to the top-level user-facing summary.
3. **Migration section (`### Migration`, required when `breaking: true`):** Exact, actionable upgrade steps.
4. **Prohibited content:** Never include `.internal_docs` references, machine-specific paths (`/home/...`, `/Users/...`, `/tmp/...`), secrets or tokens, placeholders (`TODO`, `TBD`, `FIXME`, `<component>`), or AI attribution lines.

#### Example: Standard Fragment (with optional `### Changelog`)

```markdown
---
group: core
component: kernel
type: Fixed
bump: patch
issue: 88
pr: 142
breaking: false
---

Rejected malformed participant manifests during admission with an explicit refusal reason instead of throwing an uncaught error.

### Changelog

Validated `manifest.capabilities` entries in `AdmissionValidator.check()` and returned `ERR_INVALID_MANIFEST` instead of throwing a `TypeError`.
```

#### Example: Breaking Fragment

```markdown
---
group: core
component: sdk
type: Changed
bump: minor
issue: 105
pr: 151
breaking: true
---

Required capability requests in participant manifests to declare an explicit `scope` instead of defaulting silently.

### Migration

Add `scope: "runtime"` (or `"kernel"`, `"host"`, `"any"`) to each entry under `capabilities` in `manifest.json`.
```

---

## 3. PR Gate & Policy

Release notes are strictly for **BrudOS Builders**—they answer what Builders need to know about published npm packages and Rust crates. Internal **BrudOS Developer** updates (CI workflows, build scripts, developer tooling, benchmarks, repository governance, and documentation) are not shipped to Builders and must never appear in published release notes.

### 3.1 When a Fragment Is Required

A Change Fragment in `.changes/unreleased/` is **mandatory** only for Pull Requests that modify published artifacts:
- `packages/**` (source, manifests, or exports, excluding pure markdown docs)
- `crates/**` (Rust crates, excluding pure markdown docs)

If a single PR spans multiple release groups (for example, `core` and `cli`), it must include a separate fragment for each affected `group`.

### 3.2 Exemptions & Anti-Pollution Rule

A PR is **exempt** from adding a Change Fragment when it modifies only internal or non-published paths:
- `scripts/**`, `.github/**`, `.changes/**`, `.githooks/**`, `benchmarks/**`
- Documentation (`docs/`, `docs-next/`, `README.md`, `*.md` outside `.changes/`)
- Root configuration files (`package.json`, `eslint.config.mjs`, `tsconfig*.json`, etc.) or typo/comment-only fixes

Exempt PRs describe their rationale in the Pull Request description and may state `Release impact: None (internal tooling/docs only)`. Fragments targeting internal pseudo-components (`scripts`, `ci`, `repo`, `workflow`, `internal`, `tooling`) are rejected by `npm run check:changes`.

---

## 4. Targeted Aggregation & Compilation Rules

Release preparation is always scoped to a single release group. Unrelated fragments in `.changes/unreleased/` remain untouched.

### 4.1 Filtering by Group

| Command | Target | Group Filter |
|:--|:--|:--|
| `npm run release:prepare -- <version> [--summary "<text>"]` | Core BrudOS | `group: core` |
| `npm run release:cli:prepare -- <version> [--summary "<text>"]` | CLI (`@brud/cli`) | `group: cli` |
| `npm run release:mcp:prepare -- <version> [--summary "<text>"]` | MCP (`@brud/mcp`) | `group: mcp` |
| `npm run release:participant:prepare -- <name> <version> [--summary "<text>"]` | Participant `<name>` | `group: <name>` |
| `npm run release:notes -- <group> <version> [title] [--summary "<text>"] [--changelog]` | Preview notes or changelog | `group: <group>` |

During preparation:
1. Collect all fragments in `.changes/unreleased/` whose `group` matches the target.
2. Compute the minimum required bump from the collected fragments (`major` > `minor` > `patch`) and verify `<version>` satisfies [`versioning.md`](versioning.md) (for example, rejecting a `patch` version when any matching fragment has `bump: minor` or `breaking: true`).
3. When `--summary "<text>"` (or `--summary="<text>"`) is passed with non-empty text, inject that text directly under `## Summary`; otherwise, fall back to the default summary line (`This release ships N change(s) for <Title> <version>.`).
4. Leave all fragments belonging to other `group` values untouched in `.changes/unreleased/`.

### 4.2 Generating `docs/release-notes/<target>.md`

For Core releases, `npm run release:prepare -- <version>` compiles matching fragments (`group === 'core'`) into `docs/release-notes/v<version>.md`. For MCP releases, `npm run release:mcp:prepare -- <version>` filters `.changes/unreleased/*.md` for `group === 'mcp'` and compiles `docs/release-notes/mcp-v<version>.md` (with first line `# Brud MCP <version>`), strictly conforming to [`github-releases.md`](github-releases.md) and the validators in `scripts/release/lib/notes.mjs` and `scripts/release-mcp/lib/mcp.mjs` (`checkNotes`):

1. **Title:** `# BrudOS <version>` (for Core) or `# Brud MCP <version>` (for MCP) on line 1.
2. **Bump line:** `Bump type: <PATCH | MINOR | MAJOR>`.
3. **`## Summary`:** Two to four sentences (>= 20 characters) summarizing the release for users. Security releases must state the security nature in the first line.
4. **`## Breaking changes` (only if `breaking: true` fragments exist):** One bullet per breaking fragment with its migration step, formatted as:
   `- **<component>:** <summary> <migration>. (#<pr>)`
5. **`## Changes`:** Grouped under Keep a Changelog level-3 headings in fixed order:
   - `### Added`
   - `### Changed`
   - `### Deprecated`
   - `### Removed`
   - `### Fixed`
   - `### Security`
   Empty headings are omitted. Each entry is formatted on one line:
   `- **<component>:** <past-tense description> (#<pr>)`
6. **Optional sections:** `## Upgrade notes` and `## Known issues` are included only when needed.
7. **Forbidden sections & content:** Do **not** generate `## Packages` or `## Verification` (the release pipeline appends them via `buildBody()` in `scripts/release/lib/notes.mjs`). Total body length must remain below `120,000` characters, with zero placeholders, `.internal_docs` references, machine paths, or tokens.

### 4.3 Updating Package `CHANGELOG.md`

For every package in the target release group (for example, `packages/mcp/CHANGELOG.md` when running `npm run release:mcp:prepare -- <version>`), prepend a new version section to its `CHANGELOG.md` using each fragment's `### Changelog` section (or the top-level user-facing summary when `### Changelog` is omitted):

```markdown
## [<version>] - <YYYY-MM-DD>

### Added
- **<component>:** <description> (#<pr>)
```

---

## 5. Consumption & Lifecycle

### 5.1 Archival Mechanism

When release preparation runs for `<tag>` (e.g., `v0.1.0`, `cli-v0.0.3`, `mcp-v0.0.1`, `db@0.0.3`):

1. Every fragment in `.changes/unreleased/` matching the target `group` is **moved** (not copied) to `.changes/archive/<tag>/`.
2. The generated `docs/release-notes/<target>.md`, updated `CHANGELOG.md` files, version bumps, and `.changes/archive/<tag>/` moves are committed together in the release preparation commit.
3. Moving consumed fragments out of `.changes/unreleased/` guarantees they are never double-counted in subsequent releases while preserving an auditable record of every released change.

### 5.2 Release Lifecycle & Commands

Each release group follows a consistent `prepare -> merge -> verify -> tag` sequence:

- **Core:** `npm run release:prepare -- <version>`, merge to `main`, `npm run release:verify`, `npm run release:tag -- <version> --push`
- **CLI:** `npm run release:cli:prepare -- <version>`, merge to `main`, `npm run release:cli:verify`, `npm run release:cli:tag -- <version> --push`
- **MCP:**
  1. `npm run release:mcp:prepare -- <version>` (filters `group: mcp`, compiles `docs/release-notes/mcp-v<version>.md`, updates `packages/mcp/CHANGELOG.md`, bumps `packages/mcp/package.json` and `package-lock.json`, and commits on a release branch)
  2. Merge the preparation PR to `main`, then verify: `npm run release:mcp:verify`
  3. Tag and trigger [`.github/workflows/release-mcp.yml`](../../.github/workflows/release-mcp.yml): `npm run release:mcp:tag -- <version> --push`
  4. Approve deployment in the `release-mcp` GitHub Environment (publishes with `--latest=false` on the GitHub Release)
- **Participants:** `npm run release:participant:prepare -- <name> <version>`, merge to `main`, `npm run release:participant:verify -- <name>`, `npm run release:participant:tag -- <name> <version> --push`

### 5.3 Mandatory Release Gates

Before any release tag is pushed or artifacts are published, the release pipeline must pass all six gates:

1. **Quality:** lint, formatting, and strict TypeScript typechecking (`npm run lint`, `npm run typecheck:ci`).
2. **Correctness:** unit, integration, and contract tests across Node.js packages and Rust crates.
3. **Compatibility:** supported OS (Linux, macOS, Windows), Node.js, and Rust/WASM matrix.
4. **Reliability:** concurrency, stress, recovery, and failure-injection checks where applicable.
5. **Security:** package boundary checks (`npm run check:boundaries`), isolation/cage digest verification, and dependency checks.
6. **Packaging:** clean build, tarball/crate content inspection, registry dry-runs, and clean-install smoke tests.

Foundation-maintained Participants must additionally publish reproducible benchmark reports, supported environments, known limitations, and reliability evidence.

### 5.4 Recovery & Rollback Protocols

- **Automatic prepare rollback:** If `release:prepare` fails validation or leaves the working tree inconsistent before committing, it reverts all local edits automatically and leaves `.changes/unreleased/` intact.
- **Reverting a release preparation PR (before tag/publish):** If a release preparation commit or PR is reverted before tagging or publishing:
  1. Move all fragments in `.changes/archive/<tag>/` back into `.changes/unreleased/`.
  2. Remove the unreleased `docs/release-notes/<target>.md` file (or restore its prior state) and revert the `CHANGELOG.md` and version bumps.
  3. Delete the empty `.changes/archive/<tag>/` directory.
- **Failed workflow before publish:** If CI fails in `Verify`, `Build, test and pack`, or `Smoke test`, nothing was published. Fix the defect on `main`, delete and recreate the tag on the fixed commit, and re-run.
- **Bad published release (after npm / crates.io publish):** Never delete, overwrite, or retag a published version. Fix forward by releasing a new patch/minor version, add a warning banner at the top of the defective GitHub Release, and run `npm deprecate` on the affected package versions.
