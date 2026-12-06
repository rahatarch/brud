import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isAbsolutePath, toAbsolutePath, toWorkspacePath } from '../readEngine.js';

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

const ROOT = '/ws';

describe('workspace path conversion', () => {
  const cases: readonly [string, string][] = [
    ['a/b', 'a/b'],
    ['./a/b', 'a/b'],
    ['a/b///', 'a/b'],
    ['/ws/a/b', 'a/b'],
    ['/outside/a', '/outside/a'],
  ];

  for (const [input, expected] of cases) {
    it(`converts ${JSON.stringify(input)}`, () => {
      assert.equal(toWorkspacePath(input, ROOT), expected);
    });
  }

  it('resolves kernel paths and absolute detection unchanged', () => {
    assert.equal(toAbsolutePath('a/b', ROOT), '/ws/a/b');
    assert.equal(toAbsolutePath('', ROOT), ROOT);
    assert.equal(isAbsolutePath('/a'), true);
    assert.equal(isAbsolutePath('//server/share'), true);
    assert.equal(isAbsolutePath('a/b'), false);
  });
});

describe('adversarial path input stays linear', () => {
  it('converts a 20k separator path', () => {
    const input = `a${'/'.repeat(20000)}`;
    const elapsed = fastestRunMs(() => toWorkspacePath(input, ROOT));

    assert.equal(toWorkspacePath(input, ROOT), 'a');
    assert.ok(elapsed < 2, `conversion took ${elapsed.toFixed(3)} ms`);
  });

  it('trims a 20k separator workspace root', () => {
    const hostileRoot = `${ROOT}${'/'.repeat(20000)}`;
    const elapsed = fastestRunMs(() => toWorkspacePath(`${ROOT}/a`, hostileRoot));

    assert.equal(toWorkspacePath(`${ROOT}/a`, hostileRoot), 'a');
    assert.ok(elapsed < 2, `root trim took ${elapsed.toFixed(3)} ms`);
  });
});
