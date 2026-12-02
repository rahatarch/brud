import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, cpus, totalmem, platform, release } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseService } from '../src/core/DatabaseService.js';

type DriverType = 'memory' | 'file' | 'sqlite';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(3));
}

function stats(latencies: number[], durationMs: number, errors: number) {
  const sorted = [...latencies].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const ops = latencies.length;
  return {
    ops,
    errors,
    opsPerSec: Number(((ops / durationMs) * 1000).toFixed(1)),
    avgMs: Number((sum / (ops || 1)).toFixed(3)),
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
  };
}

async function createDb(driver: DriverType, dir: string): Promise<DatabaseService> {
  const path = driver === 'sqlite' ? join(dir, 'bench.db') : driver === 'file' ? dir : undefined;
  const db = new DatabaseService({ driver, path, encryptionKey: 'bench-secret-key' });
  await db.initialize();
  return db;
}

async function runBaseline(driver: DriverType) {
  const dir = mkdtempSync(join(tmpdir(), `brud-bench-base-${driver}-`));
  try {
    const db = await createDb(driver, dir);
    const ns = db.getNamespace('bench.baseline');
    const N = driver === 'file' ? 100 : 500;

    // Warmup
    for (let i = 0; i < 10; i++) {
      await db.set(ns, `w-${i}`, { i });
      await db.get(ns, `w-${i}`);
    }

    const measure = async (fn: (i: number) => Promise<unknown>) => {
      const lats: number[] = [];
      let errors = 0;
      const t0 = performance.now();
      for (let i = 0; i < N; i++) {
        const s = performance.now();
        try {
          await fn(i);
        } catch {
          errors++;
        }
        lats.push(performance.now() - s);
      }
      return stats(lats, performance.now() - t0, errors);
    };

    const res = {
      set: await measure((i) => db.set(ns, `k-${i}`, { v: i })),
      get: await measure((i) => db.get(ns, `k-${i}`)),
      update: await measure((i) => db.update(ns, `k-${i}`, { u: i })),
      has: await measure((i) => db.has(ns, `k-${i}`)),
      list: await measure(() => db.list(ns, 'k-')),
      delete: await measure((i) => db.delete(ns, `k-${i}`)),
      secretsSet: await measure((i) => db.setSecret(ns, `s-${i}`, `secret-${i}`)),
      secretsGet: await measure((i) => db.getSecret(ns, `s-${i}`)),
      secretsList: await measure(() => db.listSecrets(ns)),
    };

    await db.shutdown();
    return res;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function runConcurrency(driver: DriverType) {
  const levels = [1, 10, 50, 100, 500];
  const out: Record<string, unknown> = {};

  for (const workers of levels) {
    const dir = mkdtempSync(join(tmpdir(), `brud-bench-conc-${driver}-${workers}-`));
    try {
      const db = await createDb(driver, dir);
      const t0 = performance.now();
      const lats: number[] = [];
      let errors = 0;

      // Independent namespaces + concurrent same-key update integrity check
      const sharedNs = db.getNamespace('shared.concurrent');
      await Promise.all(
        Array.from({ length: workers }, async (_, idx) => {
          const ns = db.getNamespace(`worker.${idx}`);
          const s = performance.now();
          try {
            await db.set(ns, 'k', { idx });
            await db.update(sharedNs, 'counter', { [`w${idx}`]: true });
          } catch {
            errors++;
          }
          lats.push(performance.now() - s);
        }),
      );

      const durationMs = performance.now() - t0;
      const merged = await db.get<Record<string, boolean>>(sharedNs, 'counter');
      const integrityOk = merged !== null && Object.keys(merged).length === workers;

      await db.shutdown();
      out[`workers_${workers}`] = { ...stats(lats, durationMs, errors), integrityOk };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return out;
}

async function runScale(driver: DriverType) {
  const sizes = driver === 'file' ? [1000] : [1000, 10000];
  const out: Record<string, unknown> = {};

  for (const count of sizes) {
    const dir = mkdtempSync(join(tmpdir(), `brud-bench-scale-${driver}-${count}-`));
    try {
      const db = await createDb(driver, dir);
      const namespaces = Array.from({ length: 10 }, (_, i) => db.getNamespace(`tenant.${i}`));
      const t0 = performance.now();
      for (let i = 0; i < count; i++) {
        await db.set(namespaces[i % 10], `rec-${i}`, { i });
      }
      const writeMs = performance.now() - t0;

      const t1 = performance.now();
      for (let i = 0; i < 200; i++) {
        await db.get(namespaces[i % 10], `rec-${i}`);
      }
      const read200Ms = performance.now() - t1;

      const t2 = performance.now();
      const listed = await db.list(namespaces[0]);
      const listMs = performance.now() - t2;

      await db.shutdown();
      out[`records_${count}`] = {
        writeTotalMs: Number(writeMs.toFixed(1)),
        writeOpsPerSec: Number(((count / writeMs) * 1000).toFixed(1)),
        read200Ms: Number(read200Ms.toFixed(1)),
        listNs0Count: listed.length,
        listNs0Ms: Number(listMs.toFixed(2)),
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return out;
}

async function runLargePayloads(driver: DriverType) {
  const sizesKb = [1, 10, 100, 1024];
  const dir = mkdtempSync(join(tmpdir(), `brud-bench-payload-${driver}-`));
  const out: Record<string, unknown> = {};
  try {
    const db = await createDb(driver, dir);
    const ns = db.getNamespace('bench.payload');

    for (const kb of sizesKb) {
      const payload = 'x'.repeat(kb * 1024);
      const t0 = performance.now();
      await db.set(ns, `doc-${kb}`, { data: payload });
      const docSetMs = Number((performance.now() - t0).toFixed(2));

      const t1 = performance.now();
      const readDoc = await db.get<{ data: string }>(ns, `doc-${kb}`);
      const docGetMs = Number((performance.now() - t1).toFixed(2));

      const t2 = performance.now();
      await db.setSecret(ns, `sec-${kb}`, payload);
      const secSetMs = Number((performance.now() - t2).toFixed(2));

      const t3 = performance.now();
      const readSec = await db.getSecret(ns, `sec-${kb}`);
      const secGetMs = Number((performance.now() - t3).toFixed(2));

      out[`${kb}KB`] = {
        docSetMs,
        docGetMs,
        secSetMs,
        secGetMs,
        integrityOk: readDoc?.data.length === payload.length && readSec?.length === payload.length,
      };
    }
    await db.shutdown();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

async function main() {
  const drivers: DriverType[] = ['memory', 'file', 'sqlite'];
  const results: Record<string, unknown> = {
    environment: {
      os: `${platform()} ${release()}`,
      node: process.version,
      cpu: cpus()[0]?.model ?? 'unknown',
      cores: cpus().length,
      totalRamGb: Number((totalmem() / 1024 ** 3).toFixed(1)),
      timestamp: new Date().toISOString(),
    },
    drivers: {},
  };

  for (const driver of drivers) {
    console.log(`Benchmarking ${driver}...`);
    (results.drivers as Record<string, unknown>)[driver] = {
      baseline: await runBaseline(driver),
      concurrency: await runConcurrency(driver),
      scale: await runScale(driver),
      largePayloads: await runLargePayloads(driver),
    };
  }

  const outPath = join(import.meta.dirname, 'results.json');
  writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(`Saved raw results to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
