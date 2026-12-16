---
group: agent
component: agent
type: Added
bump: minor
issue: 204
pr: 205
breaking: false
---

Added `brud_verify` to `@brud/agent`: it runs `brud check` and `brud doctor` for one project and returns both checklists with a single pass/fail verdict and the failing items.

### Changelog

Added `runBrudVerify` and `BRUD_VERIFY_TOOL` in `packages/agent`. `brud_verify` takes the same path/options/home input as `brud_check` and `brud_doctor`, resolves the project directory or composition file once, runs `runBrudCheck` (without doctor's `home`) then `runBrudDoctor`, and returns `{ ok, target, configPath, verdict: 'pass' | 'fail', checks: { check, doctor }, failures }`. `checks.check` and `checks.doctor` are the existing `FindingsResult` objects. `failures` collects every finding with `status: 'fail'` tagged with its `source` (`check` or `doctor`), including `cause` and `fix`; when a wrapper failed without a failing finding (a CLI error), one entry carries the wrapper's error code and message. `verdict` is `pass` only when both wrapper results are `ok` and no failures exist; warnings and info findings do not fail it. Registered `brud_verify` on the MCP server (twelve tools total) with the shared check/doctor argument parser, exported the function and types, added aggregation and dispatch tests, and documented the tool and updated the tool counts.
