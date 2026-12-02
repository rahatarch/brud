import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseService } from '../src/core/DatabaseService.js';

async function testDriver(driver: 'file' | 'sqlite') {
  const dir = mkdtempSync(join(tmpdir(), `brud-enospc-${driver}-`));
  try {
    const path = driver === 'sqlite' ? join(dir, 'test.db') : dir;
    const db = new DatabaseService({ driver, path, encryptionKey: 'enospc-key' });
    await db.initialize();
    const ns = db.getNamespace('enospc.caller');

    // 1. Commit initial data
    await db.set(ns, 'committed', { ok: true });
    await db.setSecret(ns, 'committed-secret', 'initial-secret-value');

    // 2. Attempt an oversized write under ulimit -f (when run in constrained shell)
    let writeFailed = false;
    try {
      await db.set(ns, 'oversized', { data: 'x'.repeat(256 * 1024) });
    } catch (err: unknown) {
      writeFailed = true;
      const msg = (err as Error).message;
      assert.ok(!msg.includes('initial-secret-value'), 'Error leaked secret!');
    }

    // 3. Verify previously committed data & secret are intact
    assert.deepEqual(await db.get(ns, 'committed'), { ok: true });
    assert.equal(await db.getSecret(ns, 'committed-secret'), 'initial-secret-value');

    // 4. Verify no leftover .tmp files in FileDriver
    if (driver === 'file') {
      const entriesDir = join(dir, ns, 'entries');
      const files = readdirSync(entriesDir);
      const tmps = files.filter((f) => f.endsWith('.tmp'));
      assert.equal(tmps.length, 0, `Leftover .tmp files found: ${tmps.join(', ')}`);
    }

    await db.shutdown();
    console.log(`${driver}: writeFailed=${writeFailed}, committedDataIntact=true, noLeakedSecrets=true`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  await testDriver('file');
  await testDriver('sqlite');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
