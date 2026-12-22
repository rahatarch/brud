import { beforeEach, afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DurableNodeStorageDriver } from '../drivers/DurableNodeStorageDriver.js';
import { BrudFileSystem } from '../orchestrator/BrudFileSystem.js';
import { FileSystemError } from '../operations/shared/errors.js';
import { WorkspaceViolationError } from '../internal/workspace/contracts/errors.js';

let root = '';

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'brud-fs-hardening-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function createService(options?: {
  maxFileBytes?: number;
  maxPathLength?: number;
}): Promise<{ service: BrudFileSystem; driver: DurableNodeStorageDriver }> {
  const driver = new DurableNodeStorageDriver();
  const service = new BrudFileSystem(root, driver, options);
  await service.initialize();
  return { service, driver };
}

describe('production hardening: resource limits', () => {
  it('rejects writes larger than maxFileBytes before staging', async () => {
    const { service, driver } = await createService({ maxFileBytes: 16 });

    await assert.rejects(
      service.writeAtomic('big.txt', 'x'.repeat(17)),
      (error: unknown) => error instanceof FileSystemError && error.code === 'FILE_TOO_LARGE',
    );
    await assert.rejects(
      service.createFile('big.bin', new Uint8Array(17)),
      (error: unknown) => error instanceof FileSystemError && error.code === 'FILE_TOO_LARGE',
    );
    assert.equal(await driver.exists(join(root, 'big.txt')), false);
    assert.equal(await driver.exists(join(root, 'big.bin')), false);
    assert.deepEqual(await service.readDirectory(''), []);

    await service.writeAtomic('ok.txt', 'x'.repeat(16));
    assert.equal(await service.readText('ok.txt'), 'x'.repeat(16));
  });

  it('counts UTF-8 bytes, not code units, for the write limit', async () => {
    const { service } = await createService({ maxFileBytes: 3 });

    await assert.rejects(
      service.writeAtomic('emoji.txt', '😀'),
      (error: unknown) => error instanceof FileSystemError && error.code === 'FILE_TOO_LARGE',
    );
  });

  it('rejects relative paths longer than maxPathLength', async () => {
    const { service, driver } = await createService({ maxPathLength: 32 });

    await assert.rejects(
      service.readFile(`${'a'.repeat(33)}.txt`),
      (error: unknown) => error instanceof WorkspaceViolationError && error.rule === 'PATH_VIOLATION',
    );
    assert.equal(await driver.exists(join(root, `${'a'.repeat(33)}.txt`)), false);
  });
});

describe('production hardening: stress and concurrency', () => {
  it('round-trips many concurrent unique-path writes and reads', async () => {
    const { service } = await createService();
    const count = 120;

    await Promise.all(
      Array.from({ length: count }, (_, index) =>
        service.writeAtomic(`batch/file-${String(index)}.txt`, `payload-${String(index)}`),
      ),
    );

    const contents = await Promise.all(
      Array.from({ length: count }, (_, index) =>
        service.readText(`batch/file-${String(index)}.txt`),
      ),
    );
    contents.forEach((content, index) => assert.equal(content, `payload-${String(index)}`));

    const entries = await service.readDirectory('batch');
    assert.equal(entries.length, count);
    assert.equal(entries.every((entry) => entry.isFile), true);
  });

  it('serializes heavy contention on one path without torn files or staging leftovers', async () => {
    const { service } = await createService();
    const writers = 60;

    await Promise.all(
      Array.from({ length: writers }, (_, index) =>
        service.writeAtomic('contended.txt', `value-${String(index)}`),
      ),
    );

    assert.match(await service.readText('contended.txt'), /^value-\d+$/u);
    assert.deepEqual(
      (await service.readDirectory('')).map((entry) => entry.name),
      ['contended.txt'],
    );
  });

  it('handles large payloads atomically', async () => {
    const { service } = await createService();
    const payload = new Uint8Array(1024 * 1024);
    payload.fill(7);

    await service.writeAtomic('large.bin', payload);
    assert.deepEqual(Array.from(await service.readFile('large.bin')), Array.from(payload));
  });

  it('rejects many concurrent out-of-bounds attempts without touching disk', async () => {
    const { service } = await createService();
    const attempts = Array.from({ length: 40 }, (_, index) =>
      index % 2 === 0
        ? service.readFile(`../escape-${String(index)}.txt`)
        : service.writeAtomic(`.git/hooks/hook-${String(index)}`, 'bad'),
    );
    const results = await Promise.allSettled(attempts);

    assert.equal(results.every((result) => result.status === 'rejected'), true);
    assert.deepEqual(await service.readDirectory(''), []);
  });
});
