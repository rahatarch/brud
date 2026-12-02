# Issue Standard

The single standard for every GitHub Issue in BrudOS.

## 1. Principles

1. **One problem or goal per issue.** Do not bundle unrelated bugs or features into one ticket.
2. **Stand on its own.** Write for a reader with no memory of private chats or local notes. Name the exact package, crate, command, or behavior.
3. **Verifiable outcomes.** Every issue ends with clear acceptance criteria so any contributor or reviewer knows what "done" looks like.
4. **No secrets or machine paths.** Never paste tokens, API keys, credentials, or local filesystem paths.

## 2. Title Format (Required)

```text
<type>(<scope>): <summary>
```

- **type** is one of `bug`, `feat`, `perf`, `refactor`, `docs`, `build`, `ci`, `chore`, `security`.
- **scope** is the affected package, crate, or area in lower case (for example `kernel`, `sdk`, `daemon`, `protocol`, `cli`, `rust`, `release`, `docs`).
- **summary** is imperative ("fix", "add", not "fixed" or "added"), lower case, no trailing period, and **72 characters or fewer**.

Examples:
- `bug(kernel): charge proxy method calls once in rate limiter`
- `feat(rust): add parent-pid lifetime option to brud-daemon-client`
- `docs(standards): add issue and pull request standards`

## 3. Required Structure

### Bug Report

| Section | Contents |
|:--|:--|
| **Summary** | Two to three sentences describing what is broken and its impact. |
| **Steps to Reproduce** | Numbered, minimal steps or command to trigger the bug. |
| **Expected Behavior** | What should happen instead. |
| **Actual Behavior** | What actually happens, including exact error codes or runner output. |
| **Environment** | OS, Node.js or Rust version, and package/crate version. |
| **Acceptance Criteria** | Checklist of conditions that prove the bug is fixed. |

### Feature or Task

| Section | Contents |
|:--|:--|
| **Problem / Why** | What limitation or user need this addresses, in plain English. |
| **Proposed Solution** | Required behavior and boundaries (without over-prescribing internal code). |
| **Scope** | Packages, crates, workflows, or docs affected. |
| **Acceptance Criteria** | Checklist of verifiable outcomes, including tests and documentation. |

## 4. Labels & Lifecycle

- Apply at least one primary label (`bug`, `enhancement`, `documentation`, `security`, `build`, `good first issue`).
- **Security vulnerabilities:** Do not file public issues for undisclosed security vulnerabilities; follow [SECURITY / Reporting Bugs](../../CONTRIBUTING.md#security-issues).
- An issue is closed automatically by the Pull Request that resolves it using `Closes #<issue>`.

## 5. Templates

GitHub pre-fills this structure via:
- [`.github/ISSUE_TEMPLATE/bug_report.md`](../../.github/ISSUE_TEMPLATE/bug_report.md)
- [`.github/ISSUE_TEMPLATE/feature_request.md`](../../.github/ISSUE_TEMPLATE/feature_request.md)
