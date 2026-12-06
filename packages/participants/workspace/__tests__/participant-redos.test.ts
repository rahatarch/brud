import assert from 'node:assert/strict';
import test from 'node:test';
import { WorkspaceAuthority } from '../src/participant.js';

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

test('trims every trailing separator from the workspace root', () => {
  const cases: readonly [string, string][] = [
    ['/ws', '/ws'],
    ['/ws/', '/ws'],
    ['/ws///', '/ws'],
    ['/', '/'],
    ['///', '/'],
    ['C:\\ws\\\\', 'C:\\ws'],
    ['  /ws//  ', '/ws'],
  ];

  for (const [input, expected] of cases) {
    assert.equal(new WorkspaceAuthority(input).getWorkspacePath(), expected, JSON.stringify(input));
  }
});

test('trims 20k trailing separators in under 2 ms', () => {
  const input = `/ws${'/'.repeat(20000)}`;
  const authority = new WorkspaceAuthority(input);

  assert.equal(authority.getWorkspacePath(), '/ws');

  const elapsed = fastestRunMs(() => new WorkspaceAuthority(input).getWorkspacePath());
  assert.ok(elapsed < 2, `workspace root trim took ${elapsed.toFixed(3)} ms`);
});

test('a separator-only root collapses to the filesystem root', () => {
  assert.equal(new WorkspaceAuthority('/'.repeat(20000)).getWorkspacePath(), '/');
});
