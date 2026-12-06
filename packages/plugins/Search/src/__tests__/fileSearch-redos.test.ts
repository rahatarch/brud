import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { searchFiles } from '../fileSearch.js';
import type { SearchFileSystem } from '../fsPort.js';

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

function recordingFileSystem(seen: string[]): SearchFileSystem {
  return {
    readDirectory: async (relativeDirectoryPath: string) => {
      seen.push(relativeDirectoryPath);
      return [];
    },
    stat: async () => ({ size: 0 }),
  };
}

describe('search directory normalization', () => {
  it('normalizes a relative directory before walking', async () => {
    const seen: string[] = [];
    const response = await searchFiles(recordingFileSystem(seen), {
      patterns: ['x'],
      directory: './a/b///',
    });

    assert.deepEqual(seen, ['a/b']);
    assert.equal(response.totalMatches, 0);
  });

  it('trims a 20k separator directory under 2 ms', async () => {
    const input = `a${'/'.repeat(20000)}`;
    const seen: string[] = [];
    const elapsed = await fastestRunMs(async () => {
      seen.length = 0;
      await searchFiles(recordingFileSystem(seen), { patterns: ['x'], directory: input });
    });

    assert.deepEqual(seen, ['a']);
    assert.ok(elapsed < 2, `search normalization took ${elapsed.toFixed(3)} ms`);
  });
});
