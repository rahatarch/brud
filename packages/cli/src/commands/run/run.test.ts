import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { DOCUMENT, brud, makeProject } from '../../testing/helpers.js';

function project(t: TestContext): string {
  const made = makeProject();

  t.after(made.cleanup);

  return made.dir;
}

async function scaffold(t: TestContext, name: string, flags: readonly string[] = []): Promise<string> {
  const dir = project(t);
  const result = await brud(dir, ['init', name, '--no-install', ...flags]);

  assert.equal(result.code, 0, result.err);

  return join(dir, name);
}

const PROTECTED_DOCUMENT = [
  '[BRUD]',
  '[CALL note add]',
  '{text}',
  'first line',
  '[/BRUD]',
  'last line',
  '{/text}',
  '[END]',
  '[CALL note list]',
  '[END]',
  '[/BRUD]',
].join('\n');

test('run routes one document from stdin and keeps its identity between runs', async (t) => {
  const dir = await scaffold(t, 'notes', ['--kind']);
  const state = join(dir, 'state');
  const first = await brud(dir, ['run', '--state', state], DOCUMENT);

  assert.equal(first.code, 0, first.err);

  const routed = JSON.parse(first.out) as { status: string; operations: unknown[] };

  assert.equal(routed.status, 'success');
  assert.equal(routed.operations.length, 2);

  const second = await brud(dir, ['run', '--state', state], DOCUMENT);

  assert.equal(second.code, 0, second.err);
  assert.equal((JSON.parse(second.out) as { status: string }).status, 'success');
});

test('run delivers a protected body that contains [/BRUD] intact', async (t) => {
  const dir = await scaffold(t, 'notes', ['--kind']);
  const state = join(dir, 'state');
  const result = await brud(dir, ['run', '--state', state], PROTECTED_DOCUMENT);

  assert.equal(result.code, 0, result.err);

  const routed = JSON.parse(result.out) as {
    status: string;
    operations: { result?: { data?: { notes?: string[] } } }[];
  };

  assert.equal(routed.status, 'success');
  assert.deepEqual(routed.operations.at(-1)?.result?.data?.notes, ['first line\n[/BRUD]\nlast line']);
});

test('run routes only the first document when two are concatenated', async (t) => {
  const dir = await scaffold(t, 'notes', ['--kind']);
  const state = join(dir, 'state');
  const result = await brud(dir, ['run', '--state', state], `${DOCUMENT}\n${DOCUMENT}\n`);

  assert.equal(result.code, 0, result.err);

  const routed = JSON.parse(result.out) as { status: string; operations: unknown[] };

  assert.equal(routed.status, 'success');
  assert.equal(routed.operations.length, 2);
});
