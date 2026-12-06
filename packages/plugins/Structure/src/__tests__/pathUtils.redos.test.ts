import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  baseNameRelativePath,
  extensionOf,
  joinRelativePath,
  normalizeRelativePath,
} from '../pathUtils.js';

function fastestRunMs(run: () => void, runs = 5): number {
  run();

  let fastest = Number.POSITIVE_INFINITY;

  for (let index = 0; index < runs; index += 1) {
    const started = process.hrtime.bigint();
    run();
    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    fastest = Math.min(fastest, elapsed);
  }

  return fastest;
}

describe('relative path normalization', () => {
  const cases: readonly [string, string][] = [
    ['a/b', 'a/b'],
    ['./a/b', 'a/b'],
    ['a/b///', 'a/b'],
    ['/', ''],
    ['///', ''],
    ['.', ''],
    ['./', ''],
    ['a\\b', 'a/b'],
    ['a// b', 'a// b'],
  ];

  for (const [input, expected] of cases) {
    it(`normalizes ${JSON.stringify(input)}`, () => {
      assert.equal(normalizeRelativePath(input), expected);
    });
  }
});

describe('relative path joining', () => {
  it('trims each segment and joins with one separator', () => {
    assert.equal(joinRelativePath('a', 'b'), 'a/b');
    assert.equal(joinRelativePath('/a/', '/b/'), 'a/b');
    assert.equal(joinRelativePath('', 'a', ''), 'a');
    assert.equal(joinRelativePath('./a', 'b'), 'a/b');
    assert.equal(joinRelativePath('/', '/'), '');
  });

  it('keeps base names and extensions unchanged', () => {
    assert.equal(baseNameRelativePath('a/b/'), 'b');
    assert.equal(baseNameRelativePath('a'), 'a');
    assert.equal(extensionOf('a.TS'), '.ts');
    assert.equal(extensionOf('.env'), '');
  });
});

describe('adversarial path input stays linear', () => {
  it('normalizes a 10k separator run', () => {
    const input = `a${'/'.repeat(20000)}`;
    const elapsed = fastestRunMs(() => normalizeRelativePath(input));

    assert.equal(normalizeRelativePath(input), 'a');
    assert.ok(elapsed < 2, `normalize took ${elapsed.toFixed(3)} ms`);
  });

  it('joins a 20k separator segment', () => {
    const segment = '/'.repeat(20000);
    const elapsed = fastestRunMs(() => joinRelativePath(segment, 'a'));

    assert.equal(joinRelativePath(segment, 'a'), 'a');
    assert.ok(elapsed < 2, `join took ${elapsed.toFixed(3)} ms`);
  });
});
