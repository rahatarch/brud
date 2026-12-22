---
package: "@brud/filesystem"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# Configuration & Security

## Option Keys

| Option Key | Type | Default | Description |
|:--|:--|:--|:--|
| `filesystem.root` | `string` | from `brud.workspace` | Fallback workspace root when `@brud/workspace` is not composed. |
| `workspace.path` / `workspace.root` | `string` | — | Root read through `@brud/workspace` (or fallback). |
| `filesystem.maxFileBytes` | `number` | `67108864` | Reject larger writes with `FILE_TOO_LARGE` before staging. |
| `filesystem.maxPathLength` | `number` | `4096` | Reject longer paths with `PATH_VIOLATION` before driver calls. |

## Containment Model

1. The root comes from the `brud.workspace` giver on the participant's own runtime chain (or an explicit root).
2. Every relative or absolute caller path is canonicalized through the nearest existing ancestor, `realpath`, and segment-aware root comparison.
3. Escaping symlinks, dangling symlinks, traversal segments, null bytes, sibling-prefix paths, and device/UNC forms fail with a typed `WorkspaceViolationError`.
4. Storage drivers receive only canonical absolute paths produced by the containment engine.

## Protected Paths (A10)

Reads and mutations are denied with `PROTECTED_PATH_DENIED` for these workspace-relative paths and their descendants (case-insensitive):

- `.git`
- `.brud/history`
- `.brud/settings.json`
- `.brudignore`

User rules from `<root>/.brudignore` are matched with gitignore semantics and denied with `PATH_IGNORED_BY_USER`; protected and ignored entries are omitted from `readDirectory`.

## Atomic Staging and Durability

- Staging names use `.<target>.<pid>.<uuid>.tmp` and are created with exclusive-create (`O_CREAT | O_EXCL | O_WRONLY`), so a pre-planted file or symlink fails closed.
- Staged files are flushed with `fsync` before rename. The parent directory is flushed after rename/link.
- `createFile({ overwrite: false })` publishes with an atomic hard link so exactly one creator wins across processes.
- Orphan staging files from dead processes or older than one hour are swept at initialization; `.git` is never walked.

## Capability Projection

Access is derived from the kernel's caller view, never from arguments:

- `fs:write` → writer service or authorized projection keyed by caller identity.
- `fs:read` → `ReadOnlyFacade`.
- neither → `null` refusal.
- `brud.filesystem.journal` → `official: true` only.
