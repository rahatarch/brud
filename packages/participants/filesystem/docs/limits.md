---
package: "@brud/filesystem"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# Limits & Boundaries

- **Write size:** default maximum 64 MiB per `writeAtomic`/`createFile`. Set `filesystem.maxFileBytes` to lower it. Payloads are buffered in memory, so size this limit against process memory.
- **Path length:** default maximum 4096 code units. Longer paths fail with `PATH_VIOLATION`.
- **Wire payloads:** values crossing participant boundaries should be plain JSON or `Uint8Array`; large binary payloads require the daemon transport and count against the write limit.
- **Single primary root:** the workspace root comes from `brud.workspace` (one normalized root in `v0.1.0`).
- **Local single host:** there is no distributed lock or replication. Per-path serialization is in-process; cross-process safety relies on exclusive-create staging and atomic rename/link.
- **Symlinks:** existing symlinks inside the workspace are allowed only when their target stays inside the root. The participant does not create symlinks.
- **Protected policy constants:** the A10 list is fixed in code; `.brudignore` limits are 1000 patterns and 512 characters per pattern.
