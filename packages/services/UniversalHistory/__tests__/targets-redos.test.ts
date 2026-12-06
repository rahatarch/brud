import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTargetPath, normalizeTargets } from '../unified/service/targets.js';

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

describe('target path normalization', () => {
  const cases: readonly [string, string][] = [
    ['a/b', 'a/b'],
    ['a\\b', 'a/b'],
    ['a/b///', 'a/b'],
    ['./a/b', 'a/b'],
  ];

  for (const [input, expected] of cases) {
    it(`normalizes ${JSON.stringify(input)}`, () => {
      assert.equal(normalizeTargetPath(input), expected);
    });
  }

  it('rejects the same targets as before', () => {
    for (const invalid of ['', '/a', 'C:foo', 'a/../b', 'a//b', 'a\u0000b']) {
      assert.throws(() => normalizeTargetPath(invalid), JSON.stringify(invalid));
    }
  });

  it('de-duplicates while keeping first-seen order', () => {
    assert.deepEqual(normalizeTargets(['a', './a', 'b/']), ['a', 'b']);
  });
});

describe('adversarial target input stays linear', () => {
  it('normalizes a 20k separator target', () => {
    const input = `a/b${'/'.repeat(20000)}`;
    const elapsed = fastestRunMs(() => normalizeTargetPath(input));

    assert.equal(normalizeTargetPath(input), 'a/b');
    assert.ok(elapsed < 2, `target normalization took ${elapsed.toFixed(3)} ms`);
  });
});
