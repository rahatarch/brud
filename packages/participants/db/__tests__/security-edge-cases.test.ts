import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseService } from '../src/core/DatabaseService.js';
import { FileDriver } from '../src/drivers/FileDriver.js';
import { SQLiteDriver } from '../src/drivers/SQLiteDriver.js';
import { SecretsVault } from '../src/vault/SecretsVault.js';

test('1. Path-traversal callerId is safely hashed to hex by getNamespace', () => {
  const db = new DatabaseService({ driver: 'memory', encryptionKey: 'k' });
  const ns = db.getNamespace('../../etc/passwd');
  assert.match(ns, /^[0-9a-f]{64}$/);
});

test('2. FileDriver handles prototype-like keys (constructor / toString) without returning Object.prototype', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'brud-db-proto-'));
  try {
    const driver = new FileDriver(dir);
    await driver.initialize();
    const ns = 'a'.repeat(64);
    assert.equal(await driver.get(ns, 'constructor'), null);
    assert.equal(await driver.get(ns, 'toString'), null);
    await driver.shutdown();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('3. SecretsVault sanitizes malformed ciphertext and invalid IV lengths', () => {
  const vault = new SecretsVault('test-key');
  assert.throws(
    () => vault.decrypt({ cipherText: 'not-base64!!!', iv: 'bad', tag: 'bad' }),
    /^Error: Failed to decrypt secret$/,
  );
});

test('4. FileDriver concurrent set() on different keys in same namespace preserves both keys', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'brud-db-race-'));
  try {
    const db = new DatabaseService({ driver: 'file', path: dir, encryptionKey: 'k' });
    await db.initialize();
    const ns = db.getNamespace('caller.race');

    await Promise.all([
      db.set(ns, 'k1', 'v1'),
      db.set(ns, 'k2', 'v2'),
    ]);

    assert.equal(await db.get(ns, 'k1'), 'v1');
    assert.equal(await db.get(ns, 'k2'), 'v2');
    await db.shutdown();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('5. FileDriver writes namespace files with owner-only (0600) permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'brud-db-perm-'));
  try {
    const db = new DatabaseService({ driver: 'file', path: dir, encryptionKey: 'k' });
    await db.initialize();
    const ns = db.getNamespace('caller.perm');
    await db.setSecret(ns, 'api', 'secret');

    const keyHash = createHash('sha256').update('api', 'utf8').digest('hex');
    const st = await stat(`${dir}/${ns}/secrets/${keyHash}.json`);
    assert.equal(st.mode & 0o077, 0);
    await db.shutdown();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('6. SQLiteDriver handles concurrent connections on the same file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'brud-db-sqlite-'));
  const dbFile = join(dir, 'test.db');
  try {
    const d1 = new SQLiteDriver(dbFile);
    const d2 = new SQLiteDriver(dbFile);
    await d1.initialize();
    await d2.initialize();

    await Promise.all([
      d1.set('ns', 'a', 1),
      d2.set('ns', 'b', 2),
    ]);

    assert.equal(await d1.get('ns', 'b'), 2);
    assert.equal(await d2.get('ns', 'a'), 1);

    await d1.shutdown();
    await d2.shutdown();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
