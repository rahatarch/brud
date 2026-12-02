# `@brud/db` — Stage 4: 5-Minute Sustained Workload Report

**Verdict:** **PASS**  
*(All three drivers completed 5 continuous minutes of 100% production-mirror mixed workloads with 0 errors, 0 integrity failures, and full restart persistence.)*

## 1. Summary Results (5 Minutes / Driver, 20 Concurrent Workers)

| Driver | Total Ops | Avg Ops/sec | p50 (ms) | p95 (ms) | p99 (ms) | Errors | Integrity Errors | Restart Persistence |
|:--|:--|:--|:--|:--|:--|:--|:--|:--|
| `memory` | 48,468,320 | 161,561.1 | 0.027 | 0.751 | 0.878 | 0 | 0 | N/A (ephemeral) |
| `sqlite` | 10,453,200 | 34,844.0 | 0.157 | 1.130 | 1.921 | 0 | 0 | `PASS` |
| `file` | 973,022 | 3,243.4 | 0.622 | 49.477 | 62.714 | 0 | 0 | `PASS` |

## 2. Production-Mirror Verification
- **Real implementations:** `DatabaseService`, `MemoryDriver`, `FileDriver` (real Linux FS, `0600` files, `0700` dirs, atomic `rename`), `SQLiteDriver` (`node:sqlite` + `WAL`), and `SecretsVault` (`node:crypto` AES-256-GCM).
- **Zero mocks:** No synthetic drivers, fake timers, or mocked cryptography.
- **Raw telemetry:** 10-second interval samples (RSS, heap, event-loop lag, open FDs, SQLite DB/WAL sizes) are stored in `packages/participants/db/benchmarks/stage4-results.json`.
