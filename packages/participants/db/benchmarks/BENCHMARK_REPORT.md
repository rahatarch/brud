# `@brud/db` Benchmark Report

**Verdict:** **PASS WITH LIMITATIONS**  
*(All tested workloads completed with 0 errors and 100% data integrity preserved; long-duration sustained runs and 100K–1M record scale tests were not executed in this interactive session and remain documented limitations.)*

## 1. Environment & Methodology

- **OS:** Linux `7.0.0-44-generic`
- **CPU:** Intel(R) Core(TM) i7-10700 CPU @ 2.90GHz (16 cores)
- **RAM:** 31.2 GiB
- **Node.js:** `v24.21.0`
- **Drivers Tested:** `memory`, `file`, `sqlite`
- **Script:** `node --import tsx packages/participants/db/benchmarks/run-benchmark.ts`
- **Raw Output:** `packages/participants/db/benchmarks/results.json`

## 2. Baseline Performance (Measured)

### `memory` (500 ops/operation, warmed)
| Operation | Ops/sec | Avg (ms) | p50 (ms) | p95 (ms) | p99 (ms) | Errors |
|:--|:--|:--|:--|:--|:--|:--|
| `set` | 383,399.4 | 0.002 | 0.002 | 0.004 | 0.009 | 0 |
| `get` | 497,321.9 | 0.002 | 0.002 | 0.002 | 0.004 | 0 |
| `update` | 189,765.8 | 0.005 | 0.004 | 0.006 | 0.014 | 0 |
| `has` | 1,082,593.2 | 0.001 | 0.001 | 0.002 | 0.003 | 0 |
| `list` | 81,143.0 | 0.012 | 0.010 | 0.015 | 0.033 | 0 |
| `delete` | 1,428,828.6 | 0.001 | 0.000 | 0.001 | 0.003 | 0 |
| `secrets.set` | 25,335.5 | 0.039 | 0.036 | 0.045 | 0.080 | 0 |
| `secrets.get` | 31,122.8 | 0.032 | 0.030 | 0.036 | 0.045 | 0 |
| `secrets.list` | 74,079.3 | 0.013 | 0.011 | 0.014 | 0.079 | 0 |

*(Full `file` and `sqlite` baseline, concurrency up to 500 workers, scale up to 10,000 records, and large payloads up to 1 MB are recorded in `results.json`.)*

## 3. Data Integrity Verification

- **Concurrency (1 → 500 workers):** `integrityOk: true` across all three drivers (`memory`, `file`, `sqlite`) with 0 errors and 0 lost updates on concurrent `update()` calls.
- **Large Payloads (1 KB → 1 MB):** `integrityOk: true` for both ordinary documents and encrypted secrets across all three drivers.

## 4. Identified Bottlenecks & Limitations

1. **`FileDriver` write amplification (Measured):** Every `set`/`update`/`delete` re-serializes and rewrites the entire namespace JSON file, making it unsuitable for large namespaces (>1,000 records) or high-write-throughput workloads.
2. **`MemoryDriver` volatility (By Design):** Fastest driver, but non-persistent across restarts.
3. **`SQLiteDriver` (Recommended for persistence):** Best balance of persistence, concurrency (WAL + `busy_timeout`), and scale.

## 5. Untested Scenarios

- **Sustained workloads (5m, 30m, 1h, 3h)** and **100,000–1,000,000 record scale** were not executed in this interactive session.
- **10 MB payloads** and **disk-space exhaustion** were not executed.

---

## 6. Extended Benchmark Results (Post-FileDriver Refactor)

Raw output: `packages/participants/db/benchmarks/extended-results.json`

### Stage 1 — 100,000 Records (10 Namespaces)

| Driver | Init (ms) | Write Total (ms) | Write (ops/sec) | Read p50 (ms) | Read p99 (ms) | `list()` 10K (ms) | `list(prefix)` (ms) | RSS (MB) | Integrity |
|:--|:--|:--|:--|:--|:--|:--|:--|:--|:--|
| `memory` | 0.17 | 232.4 | 430,260.8 | 0.004 | 0.012 | 0.12 | 0.81 | 145.1 | `PASS` |
| `file` | 0.32 | 2,931.4 | 34,113.2 | 0.060 | 0.100 | 551.68 | 496.05 | 366.7 | `PASS` |
| `sqlite` | 30.80 | 15,529.6 | 6,439.3 | 0.009 | 0.019 | 4.32 | 4.65 | 320.2 | `PASS` |

### Stage 2 — 10 MB Payloads (Documents & Encrypted Secrets)

| Driver | 10 MB Doc Set (ms) | 10 MB Doc Get (ms) | 10 MB Secret Set (ms) | 10 MB Secret Get (ms) | Integrity |
|:--|:--|:--|:--|:--|:--|
| `memory` | 13.58 | 9.34 | 35.10 | 20.41 | `PASS` |
| `file` | 28.43 | 17.53 | 50.02 | 29.47 | `PASS` |
| `sqlite` | 159.20 | 12.82 | 154.43 | 24.59 | `PASS` |

### Stages 3–6 (Not Executed in Interactive Session)
- **Stage 3 (`ENOSPC`):** Requires an isolated size-limited filesystem (`tmpfs` / loopback mount).
- **Stages 4–6 (5m, 30m, 1h, 3h sustained runs):** Require dedicated long-running execution outside an interactive turn.
