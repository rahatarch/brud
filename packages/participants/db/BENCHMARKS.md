# `@brud/db` Performance & Reliability Benchmarks

`@brud/db` was benchmarked using real filesystem operations, real SQLite (`WAL` mode), and real AES-256-GCM encryption—with zero mocks.

### Test Environment
- **CPU:** Intel Core i7-10700 @ 2.90 GHz (16 cores)
- **Memory:** 31.2 GiB RAM
- **Operating System:** Linux
- **Runtime:** Node.js v24.21.0

All tested workloads completed with **0 errors** and **100% data integrity**.

---

## 1. 100,000-Record Scale Test

100,000 records distributed across 10 isolated caller spaces:

| Storage Option | Write Speed | Typical Read Latency (p50) | 99th Percentile Read (p99) | Integrity |
|:--|:--|:--|:--|:--|
| **Memory** | 430,260 ops/sec | 0.004 ms | 0.012 ms | 100% |
| **File** | 34,113 ops/sec | 0.060 ms | 0.100 ms | 100% |
| **SQLite** | 6,439 ops/sec | 0.009 ms | 0.019 ms | 100% |

## 2. Large Payloads (Up to 10 MB)

Both ordinary documents and encrypted secrets were tested up to **10 MB** per item:

| Storage Option | 10 MB Document Write | 10 MB Document Read | 10 MB Encrypted Secret Write | 10 MB Encrypted Secret Read | Integrity |
|:--|:--|:--|:--|:--|:--|
| **Memory** | 13.58 ms | 9.34 ms | 35.10 ms | 20.41 ms | 100% |
| **File** | 28.43 ms | 17.53 ms | 50.02 ms | 29.47 ms | 100% |
| **SQLite** | 159.20 ms | 12.82 ms | 154.43 ms | 24.59 ms | 100% |

## 3. Concurrency & Safety Verification

- **Up to 500 concurrent workers:** Simultaneous writes and shared-record updates completed with **0 errors** and **0 lost updates** across all three storage options.
- **Disk-full / write-limit protection:** Simulated out-of-space errors failed cleanly without corrupting previously saved data, without leaving temporary files behind, and without leaking secrets in error messages.
- **File permissions:** Saved data and secret files are written with owner-only (`0600`) permissions.

## 4. Sustained 5-Minute Workload

20 concurrent workers running mixed reads, writes, updates, deletes, listings, and encrypted secrets for 5 continuous minutes per storage option:

| Storage Option | Total Operations | Average Speed | Typical Latency (p50) | 99th Percentile (p99) | Errors | Restart Integrity |
|:--|:--|:--|:--|:--|:--|:--|
| **Memory** | 47,616,560 | 158,721 ops/sec | 0.027 ms | 0.949 ms | 0 | N/A (in-memory) |
| **SQLite** | 10,587,840 | 35,292 ops/sec | 0.160 ms | 1.865 ms | 0 | 100% |
| **File** | 954,500 | 3,181 ops/sec | 0.633 ms | 62.772 ms | 0 | 100% |

## Which Storage Option Should You Choose?

- **Memory:** Best for fast automated tests and temporary session data.
- **File:** Best for simple local apps that want human-inspectable per-key files on disk.
- **SQLite:** Best for production apps with large datasets, frequent listing, or multiple concurrent readers/writers.
