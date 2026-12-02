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

async function createDb(driver: DriverType, dir: string): Promise<DatabaseService> {
  const path = driver === 'sqlite' ? join(dir, 'bench.db') : driver === 'file' ? dir : undefined;
  const db = new DatabaseService({ driver, path, encryptionKey: 'bench-secret-key' });
  await db.initialize();
  return db;
}

async function runStage1_100K(driver: DriverType) {
  const dir = mkdtempSync(join(tmpdir(), `brud-ext-100k-${driver}-`));
  const TOTAL = 100_000;
  const NAMESPACES = 10;
  try {
    const tInit0 = performance.now();
    const db = await createDb(driver, dir);
    const initMs = Number((performance.now() - tInit0).toFixed(2));
    const namespaces = Array.from({ length: NAMESPACES }, (_, i) => db.getNamespace(`tenant.${i}`));

    const tWrite0 = performance.now();
    // Batch in groups of 500 for async concurrency
    for (let base = 0; base < TOTAL; base += 500) {
      const batch = [];
      for (let i = base; i < Math.min(base + 500, TOTAL); i++) {
        batch.push(db.set(namespaces[i % NAMESPACES], `rec-${i}`, { i, tag: `t-${i % 50}` }));
      }
      await Promise.all(batch);
    }
    const writeMs = performance.now() - tWrite0;

    // Read 1,000 samples
    const readLats: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const idx = (i * 97) % TOTAL;
      const s = performance.now();
      const val = await db.get<{ i: number }>(namespaces[idx % NAMESPACES], `rec-${idx}`);
      readLats.push(performance.now() - s);
      if (!val || val.i !== idx) {
        throw new Error(`Integrity failure on read rec-${idx}`);
      }
    }
    readLats.sort((a, b) => a - b);

    // list() on 1 namespace (10,000 keys)
    const tList0 = performance.now();
    const listed = await db.list(namespaces[0]);
    const listMs = Number((performance.now() - tList0).toFixed(2));

    // list(prefix)
    const tPrefix0 = performance.now();
    const prefixed = await db.list(namespaces[0], 'rec-100');
    const listPrefixMs = Number((performance.now() - tPrefix0).toFixed(2));

    const memMb = Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1));
    await db.shutdown();

    return {
      records: TOTAL,
      namespaces: NAMESPACES,
      initMs,
      writeTotalMs: Number(writeMs.toFixed(1)),
      writeOpsPerSec: Number(((TOTAL / writeMs) * 1000).toFixed(1)),
      readP50Ms: percentile(readLats, 50),
      readP95Ms: percentile(readLats, 95),
      readP99Ms: percentile(readLats, 99),
      listCount: listed.length,
      listMs,
      listPrefixCount: prefixed.length,
      listPrefixMs,
      rssMb: memMb,
      integrityOk: listed.length === TOTAL / NAMESPACES,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function runStage2_10MB(driver: DriverType) {
  const sizesKb = [1, 1024, 10240]; // 1 KB, 1 MB, 10 MB
  const dir = mkdtempSync(join(tmpdir(), `brud-ext-10mb-${driver}-`));
  const out: Record<string, unknown> = {};
  try {
    const db = await createDb(driver, dir);
    const ns = db.getNamespace('bench.10mb');

    for (const kb of sizesKb) {
      const payload = 'a'.repeat(kb * 1024);
      const t0 = performance.now();
      await db.set(ns, `doc-${kb}`, { data: payload });
      const docSetMs = Number((performance.now() - t0).toFixed(2));

      const t1 = performance.now();
      const doc = await db.get<{ data: string }>(ns, `doc-${kb}`);
      const docGetMs = Number((performance.now() - t1).toFixed(2));

      const t2 = performance.now();
      await db.setSecret(ns, `sec-${kb}`, payload);
      const secSetMs = Number((performance.now() - t2).toFixed(2));

      const t3 = performance.now();
      const sec = await db.getSecret(ns, `sec-${kb}`);
      const secGetMs = Number((performance.now() - t3).toFixed(2));

      out[`${kb}KB`] = {
        docSetMs,
        docGetMs,
        secSetMs,
        secGetMs,
        integrityOk: doc?.data.length === payload.length && sec?.length === payload.length,
      };
    }
    await db.shutdown();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

async function main() {
  const results: Record<string, unknown> = {
    environment: {
      os: `${platform()} ${release()}`,
      node: process.version,
      cpu: cpus()[0]?.model ?? 'unknown',
      cores: cpus().length,
      totalRamGb: Number((totalmem() / 1024 ** 3).toFixed(1)),
      timestamp: new Date().toISOString(),
    },
    stage1_100k: {},
    stage2_10mb: {},
  };

  for (const driver of ['memory', 'sqlite', 'file'] as DriverType[]) {
    console.log(`Stage 1 (100K): ${driver}...`);
    (results.stage1_100k as Record<string, unknown>)[driver] = await runStage1_100K(driver);
    console.log(`Stage 2 (10MB): ${driver}...`);
    (results.stage2_10mb as Record<string, unknown>)[driver] = await runStage2_10MB(driver);
  }

  const outPath = join(import.meta.dirname, 'extended-results.json');
  writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(`Saved extended results to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
