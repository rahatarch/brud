import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { IStorageDriver } from '../contracts/index.js';
import { parseStagingFileName, sweepStaleStagingFiles } from '../operations/shared/staging.js';

function fastestRunMs(run: () => Promise<unknown>, runs = 5): Promise<number> {
  return (async () => {
    let fastest = Number.POSITIVE_INFINITY;

    for (let index = 0; index < runs; index += 1) {
      const started = process.hrtime.bigint();
      await run();
      const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
      fastest = Math.min(fastest, elapsed);
    }

    return fastest;
  })();
}

function recordingDriver(seen: string[]): IStorageDriver {
  return {
    readDir: async () => [{ name: 'plain.txt', isFile: true, isDirectory: false }],
    lstat: async (absolutePath: string) => {
      seen.push(absolutePath);
      return { mtimeMs: 0 };
    },
    deleteFile: async () => undefined,
  } as unknown as IStorageDriver;
}

describe('staging sweep paths', () => {
  it('joins one separator regardless of trailing separators', async () => {
    const seen: string[] = [];
    await sweepStaleStagingFiles(recordingDriver(seen), '/ws///', { now: () => 0 });

    assert.deepEqual(seen, ['/ws/plain.txt']);
  });

  it('trims a 20k separator root under 2 ms', async () => {
    const root = `/ws${'/'.repeat(20000)}`;
    const seen: string[] = [];
    const elapsed = await fastestRunMs(async () => {
      seen.length = 0;
      await sweepStaleStagingFiles(recordingDriver(seen), root, { now: () => 0 });
    });

    assert.equal(seen.length, 1);
    assert.equal(seen[0], '/ws/plain.txt');
    assert.ok(elapsed < 2, `staging sweep took ${elapsed.toFixed(3)} ms`);
  });
});

describe('staging file identity', () => {
  it('parses the staging suffix and rejects other names', () => {
    const identity = parseStagingFileName('.a.txt.123.123e4567-e89b-12d3-a456-426614174000.tmp', 0, 5000);

    assert.equal(identity?.pid, 123);
    assert.equal(parseStagingFileName('a.txt', 0, 0), null);
    assert.equal(parseStagingFileName('.a.txt.123.tmp', 0, 0), null);
  });
});
