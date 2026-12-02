import { execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { DatabaseService } from '../src/core/DatabaseService.js';

type DriverType = 'memory' | 'file' | 'sqlite';

const DURATION_MS = Number(process.env.STAGE4_DURATION_MS ?? 5 * 60 * 1000); // 5 minutes per driver
const SAMPLE_INTERVAL_MS = 10_000;
const WORKERS = 20;
const CALLERS = ['caller.alpha', 'caller.beta', 'caller.gamma', 'caller.delta'];

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(3));
}

function getOpenFdCount(): number {
  try {
    return readdirSync('/proc/self/fd').length;
  } catch {
    return -1;
  }
}

async function runDriver5m(driver: DriverType) {
  const dir = mkdtempSync(join(tmpdir(), `brud-stage4-${driver}-`));
  const dbPath = driver === 'sqlite' ? join(dir, 'stage4.db') : driver === 'file' ? dir : undefined;

  const db = new DatabaseService({ driver, path: dbPath, encryptionKey: 'stage4-prod-mirror-key' });
  await db.initialize();

  const namespaces = CALLERS.map((c) => db.getNamespace(c));
  // Independent expected state per namespace
  const expectedDocs = new Map<string, Map<string, unknown>>();
  const expectedSecrets = new Map<string, Map<string, string>>();
  for (const ns of namespaces) {
    expectedDocs.set(ns, new Map());
    expectedSecrets.set(ns, new Map());
  }

  const elDelay = monitorEventLoopDelay({ resolution: 20 });
  elDelay.enable();

  const samples: Array<Record<string, unknown>> = [];
  const allLatencies: number[] = [];
  let totalOps = 0;
  let totalErrors = 0;
  let intervalOps = 0;
  let intervalErrors = 0;
  let intervalLatencies: number[] = [];

  const startTime = performance.now();
  const endTime = startTime + DURATION_MS;

  const sampler = setInterval(() => {
    const mem = process.memoryUsage();
    let sqliteDbBytes = 0;
    let sqliteWalBytes = 0;
    if (driver === 'sqlite' && dbPath) {
      try { sqliteDbBytes = statSync(dbPath).size; } catch { /* ignore */ }
      try { sqliteWalBytes = statSync(`${dbPath}-wal`).size; } catch { /* ignore */ }
    }

    const sorted = [...intervalLatencies].sort((a, b) => a - b);
    samples.push({
      elapsedSec: Math.round((performance.now() - startTime) / 1000),
      opsPerSec: Number((intervalOps / (SAMPLE_INTERVAL_MS / 1000)).toFixed(1)),
      errors: intervalErrors,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      p99Ms: percentile(sorted, 99),
      rssMb: Number((mem.rss / 1024 / 1024).toFixed(1)),
      heapUsedMb: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
      eventLoopP99Ms: Number((elDelay.percentile(99) / 1e6).toFixed(2)),
      openFds: getOpenFdCount(),
      ...(driver === 'sqlite' ? { sqliteDbBytes, sqliteWalBytes } : {}),
    });

    intervalOps = 0;
    intervalErrors = 0;
    intervalLatencies = [];
    elDelay.reset();
  }, SAMPLE_INTERVAL_MS);

  // Worker loop
  const workerFn = async (workerId: number) => {
    let seq = 0;
    while (performance.now() < endTime) {
      const nsIdx = (workerId + seq) % namespaces.length;
      const ns = namespaces[nsIdx];
      const key = `w${workerId}-k${seq % 25}`;
      const secKey = `w${workerId}-s${seq % 10}`;
      const op = seq % 10;
      seq++;

      const t0 = performance.now();
      try {
        if (op === 0 || op === 1) {
          const val = { workerId, seq, payload: 'data-' + 'x'.repeat(128) };
          await db.set(ns, key, val);
          expectedDocs.get(ns)!.set(key, val);
        } else if (op === 2 || op === 3) {
          await db.get(ns, key);
        } else if (op === 4) {
          await db.has(ns, key);
        } else if (op === 5) {
          await db.list(ns, `w${workerId}-`);
        } else if (op === 6) {
          await db.delete(ns, key);
          expectedDocs.get(ns)!.delete(key);
        } else if (op === 7) {
          const secVal = `secret-${workerId}-${seq}`;
          await db.setSecret(ns, secKey, secVal, { workerId });
          expectedSecrets.get(ns)!.set(secKey, secVal);
        } else if (op === 8) {
          await db.getSecret(ns, secKey);
        } else {
          const metas = await db.listSecrets(ns);
          for (const m of metas) {
            if ('cipherText' in m || 'plaintext' in m) {
              throw new Error('Secret metadata leaked sensitive fields');
            }
          }
        }
      } catch {
        totalErrors++;
        intervalErrors++;
      }
      const lat = performance.now() - t0;
      totalOps++;
      intervalOps++;
      allLatencies.push(lat);
      intervalLatencies.push(lat);
    }
  };

  await Promise.all(Array.from({ length: WORKERS }, (_, i) => workerFn(i)));
  clearInterval(sampler);
  elDelay.disable();

  // Verify integrity against expected state
  let integrityErrors = 0;
  for (const ns of namespaces) {
    for (const [k, exp] of expectedDocs.get(ns)!.entries()) {
      const actual = await db.get(ns, k);
      if (JSON.stringify(actual) !== JSON.stringify(exp)) {
        integrityErrors++;
      }
    }
    for (const [sk, expSec] of expectedSecrets.get(ns)!.entries()) {
      const actualSec = await db.getSecret(ns, sk);
      if (actualSec !== expSec) {
        integrityErrors++;
      }
    }
  }

  await db.shutdown();

  // Reinitialization check for persistent drivers
  let restartIntegrityOk = true;
  if (driver === 'file' || driver === 'sqlite') {
    const db2 = new DatabaseService({ driver, path: dbPath, encryptionKey: 'stage4-prod-mirror-key' });
    await db2.initialize();
    for (const ns of namespaces) {
      for (const [k, exp] of expectedDocs.get(ns)!.entries()) {
        const actual = await db2.get(ns, k);
        if (JSON.stringify(actual) !== JSON.stringify(exp)) {
          restartIntegrityOk = false;
        }
      }
      for (const [sk, expSec] of expectedSecrets.get(ns)!.entries()) {
        const actualSec = await db2.getSecret(ns, sk);
        if (actualSec !== expSec) {
          restartIntegrityOk = false;
        }
      }
    }
    await db2.shutdown();
  }

  rmSync(dir, { recursive: true, force: true });

  const sortedAll = [...allLatencies].sort((a, b) => a - b);
  return {
    driver,
    durationMs: Math.round(performance.now() - startTime),
    workers: WORKERS,
    totalOps,
    totalErrors,
    avgOpsPerSec: Number(((totalOps / (DURATION_MS / 1000))).toFixed(1)),
    p50Ms: percentile(sortedAll, 50),
    p95Ms: percentile(sortedAll, 95),
    p99Ms: percentile(sortedAll, 99),
    integrityErrors,
    restartIntegrityOk,
    samples,
  };
}

async function main() {
  const gitCommit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  const results: Record<string, unknown> = {
    environment: {
      os: `${platform()} ${release()}`,
      node: process.version,
      cpu: cpus()[0]?.model ?? 'unknown',
      cores: cpus().length,
      totalRamGb: Number((totalmem() / 1024 ** 3).toFixed(1)),
      gitCommit,
      timestamp: new Date().toISOString(),
    },
    drivers: {},
  };

  for (const driver of ['memory', 'sqlite', 'file'] as DriverType[]) {
    console.log(`Starting 5-minute sustained workload for ${driver}...`);
    (results.drivers as Record<string, unknown>)[driver] = await runDriver5m(driver);
    console.log(`Completed ${driver}.`);
  }

  const outPath = join(import.meta.dirname, 'stage4-results.json');
  writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(`Saved Stage 4 results to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
