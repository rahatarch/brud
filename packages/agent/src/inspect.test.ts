import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { BrudCliRunner } from './brud-cli.js';
import { resolveInspectTarget, runBrudInspect } from './inspect.js';

function project(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'brud-agent-inspect-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'brud.config.json'), JSON.stringify({ services: [] }), 'utf8');
  return dir;
}

const DOCUMENT = {
  participants: [{ id: 'demo.vault', tier: 'userland', initialized: true }],
  kinds: [{ kind: 'note', description: 'Keep short notes', operations: { add: {}, list: {} } }],
  packages: [{
    id: 'demo',
    path: './src/participants/demo/index.mjs',
    official: true,
    requires: null,
    exposures: [{ name: 'demo.vault', capabilities: ['vault:read'], resolves: { none: false, policy: true } }],
  }],
};

test('brud_inspect returns participants, kinds, and package exposures', async (t) => {
  const dir = project(t);
  const calls: { args: readonly string[]; cwd: string }[] = [];
  const run: BrudCliRunner = async (args, cwd) => {
    calls.push({ args, cwd });
    return { code: 0, stdout: JSON.stringify({ config: join(dir, 'brud.config.json'), ...DOCUMENT }), stderr: '' };
  };

  const result = await runBrudInspect({ path: dir }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.target, dir);
  assert.equal(result.configPath, join(dir, 'brud.config.json'));
  assert.deepEqual(result.participants, [{ id: 'demo.vault', tier: 'userland', initialized: true }]);
  assert.deepEqual(result.kinds, [{ kind: 'note', description: 'Keep short notes', operations: { add: {}, list: {} } }]);
  assert.deepEqual(result.packages, DOCUMENT.packages);
  assert.deepEqual(calls, [{ args: ['inspect', join(dir, 'brud.config.json'), '--json'], cwd: dir }]);
});

test('brud_inspect mirrors repeated --cap probes', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const run: BrudCliRunner = async (args) => {
    calls.push([...args]);
    return { code: 0, stdout: JSON.stringify({ ...DOCUMENT }), stderr: '' };
  };

  const result = await runBrudInspect({ path: dir, capabilities: ['vault:read', 'vault:write'] }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(calls[0], ['inspect', join(dir, 'brud.config.json'), '--json', '--cap', 'vault:read', '--cap', 'vault:write']);
});

test('brud_inspect accepts a composition file path', async (t) => {
  const dir = project(t);
  const configPath = join(dir, 'brud.config.json');
  let seenCwd = '';
  const run: BrudCliRunner = async (args, cwd) => {
    seenCwd = cwd;
    assert.equal(args[1], configPath);
    return { code: 0, stdout: JSON.stringify({ ...DOCUMENT }), stderr: '' };
  };

  const target = resolveInspectTarget(configPath);
  assert.deepEqual(target, { projectDir: dir, configPath });

  const result = await runBrudInspect({ path: configPath }, { run });
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(seenCwd, dir);
});

test('brud_inspect surfaces finding causes on a CLI failure', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async () => ({
    code: 1,
    stdout: JSON.stringify({
      ok: false,
      config: join(dir, 'brud.config.json'),
      findings: [{ id: 'composition.parse', title: 'The composition parses', status: 'fail', cause: 'no composition' }],
    }),
    stderr: '',
  });

  const result = await runBrudInspect({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'INSPECT_FAILED');
  assert.match(result.error?.message ?? '', /The composition parses: no composition/u);
  assert.equal((result.findings as unknown[]).length, 1);
  assert.equal(result.cliExitCode, 1);
});

test('brud_inspect reports a missing composition without running the CLI', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'brud-agent-inspect-empty-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let called = 0;
  const run: BrudCliRunner = async () => {
    called += 1;
    return { code: 0, stdout: '{}', stderr: '' };
  };

  const result = await runBrudInspect({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'NO_COMPOSITION');
  assert.equal(called, 0);
});

test('brud_inspect rejects output without participants and kinds', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async () => ({ code: 0, stdout: JSON.stringify({ config: 'x' }), stderr: '' });

  const result = await runBrudInspect({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'INSPECT_OUTPUT_INVALID');
});

test('an empty composition is returned as empty arrays', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async () => ({ code: 0, stdout: JSON.stringify({ participants: [], kinds: [], packages: [] }), stderr: '' });

  const result = await runBrudInspect({ path: dir }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(result.participants, []);
  assert.deepEqual(result.kinds, []);
  assert.deepEqual(result.packages, []);
});

test('brud_inspect reports a missing CLI', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async () => { throw new Error('spawn brud ENOENT'); };

  const result = await runBrudInspect({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'CLI_NOT_FOUND');
});
