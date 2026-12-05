# Pull Request Standard

The single standard for every Pull Request in BrudOS.

## 1. Principles

1. **Never commit directly to `main`.** Every change—code, build, workflow, or documentation—must be made on a dedicated branch and merged through a Pull Request.
2. **One logical change per PR.** Keep PRs focused so they are fast to review, test, and revert if needed.
3. **Linked to an Issue.** Every code, build, or workflow PR (`packages/`, `crates/`, `scripts/`, `.github/workflows/`) must link the GitHub Issue it resolves (`Closes #<issue>`).
4. **Green CI before merge.** Do not merge a PR while required status checks are failing or skipped.
5. **Atomic Code & Docs Invariant.** Every PR that adds new features (`Added`), changes public behavior (`Changed`), or introduces breaking changes (`breaking: true`) in a package MUST include the corresponding documentation update in `packages/<package>/docs/` (and its mirrored `docs-next/` copy) within that same PR. No separate "docs later" PRs are allowed.

## 2. Branch Naming

```text
<type>/<short-kebab-summary>
```

Examples:
- `fix/kernel-proxy-rate-limit`
- `feat/rust-daemon-client`
- `docs/issue-pr-standards`
- `ci/release-crate-integrity`

## 3. PR Title Format (Required)

```text
<type>(<scope>): <summary>
```

- Follows the exact same rules as [Commit Message Guidelines](../../CONTRIBUTING.md#commit-message-guidelines):
  - **type**: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`, `revert`.
  - **scope**: lower-case package or area (optional for repo-wide changes).
  - **summary**: imperative, lower case, no trailing period, **72 characters or fewer**.

## 4. Required Body Structure

Every Pull Request uses the following sections in order:

| Section | Contents |
|:--|:--|
| **Linked Issue** | `Closes #<issue>` for code, build, or workflow PRs (or `N/A` for standalone docs/typo PRs). |
| **Why** | One to three sentences explaining the problem solved or capability added. |
| **What Changed** | Concise bullet list of behavioral, API, or file changes. |
| **Compatibility / Security** | Breaking changes, permission/boundary impacts, migration steps, or `None.`. |
| **Verification** | Exact commands run locally (`npm run ...`, `cargo test ...`) and their observed results. |
| **Checklist** | Confirmation of commit standard, tests, and documentation updates. |

## 5. Writing Rules

- **Stand on its own.** Describe the final state of the change for a reader with no memory of the conversation or dead ends along the way.
- **No AI attribution lines.** Never add `Co-Authored-By:` naming an AI tool, `"Generated with ..."`, or session links to PR descriptions or commit messages.
- **No fabricated verification.** Only list commands you actually ran after your final edit and observed passing.
- **No secrets or local paths.** Never include tokens, credentials, or machine-specific paths.

## 6. Merge & Review Gate

1. All commits in the PR pass `npm run check:commits` (**Commit Standard** workflow).
2. Relevant build, lint, boundary, and test checks pass on CI.
3. For PRs with `Added`, `Changed`, or `breaking: true` fragments affecting `packages/<name>/src/**`, `npm run check:changes` verifies that `packages/<name>/docs/**` (or `docs-next/**`) is updated in the same PR, and `npm run docs:check` passes.
4. Merge cleanly (prefer squash or merge commit matching the PR title) and delete the feature branch after merge.

## 7. Template

GitHub pre-fills this structure via [`.github/PULL_REQUEST_TEMPLATE.md`](../../.github/PULL_REQUEST_TEMPLATE.md).
