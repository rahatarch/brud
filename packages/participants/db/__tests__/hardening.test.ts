import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseService } from '../src/core/DatabaseService.js';
import { SecretsVault } from '../src/vault/SecretsVault.js';

test('rejects missing or empty callerId instead of falling back to anonymous', () => {
  const db = new DatabaseService({ driver: 'memory', encryptionKey: 'test-key-1' });
  assert.throws(() => db.getNamespace(undefined), /identity|caller/i);
  assert.throws(() => db.getNamespace(''), /identity|caller/i);
  assert.throws(() => db.getNamespace('   '), /identity|caller/i);
});

test('isolates data and secrets between different callers', async () => {
  const db = new DatabaseService({ driver: 'memory', encryptionKey: 'test-key-1' });
  await db.initialize();

  const nsA = db.getNamespace('caller.a');
  const nsB = db.getNamespace('caller.b');
  assert.notEqual(nsA, nsB);

  await db.set(nsA, 'token', 'a-data');
  await db.setSecret(nsA, 'apiKey', 'secret-a');

  assert.equal(await db.get(nsB, 'token'), null);
  assert.equal(await db.getSecret(nsB, 'apiKey'), null);

  await db.shutdown();
});

test('update() is atomic under concurrent writes on the same key', async () => {
  const db = new DatabaseService({ driver: 'memory', encryptionKey: 'test-key-1' });
  await db.initialize();
  const ns = db.getNamespace('caller.concurrent');

  await Promise.all([
    db.update(ns, 'profile', { a: 1 }),
    db.update(ns, 'profile', { b: 2 }),
    db.update(ns, 'profile', { c: 3 }),
  ]);

  const result = await db.get<Record<string, number>>(ns, 'profile');
  assert.deepEqual(result, { a: 1, b: 2, c: 3 });

  await db.shutdown();
});

test('SecretsVault rejects missing encryption key instead of using a hardcoded default', () => {
  const prev = process.env.BRUD_DB_SECRET_KEY;
  delete process.env.BRUD_DB_SECRET_KEY;
  try {
    assert.throws(() => new SecretsVault(undefined), /key/i);
  } finally {
    if (prev !== undefined) process.env.BRUD_DB_SECRET_KEY = prev;
  }
});

test('SecretsVault sanitizes decryption errors', () => {
  const vault = new SecretsVault('correct-key');
  const record = vault.encrypt('k', 'super-secret-value');
  const wrongVault = new SecretsVault('wrong-key');

  assert.throws(() => wrongVault.decrypt(record), (err: Error) => {
    return !err.message.includes('super-secret-value') && !err.message.includes('wrong-key');
  });
});
