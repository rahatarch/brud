import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeName, runBrudInit } from './brud-init.js';

const CLI = fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url));

function workspace(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'brud-agent-init-'));

  process.env.BRUD_CLI_PATH = CLI;
  t.after(() => {
    delete process.env.BRUD_CLI_PATH;
    rmSync(dir, { recursive: true, force: true });
  });

  return dir;
}

function hasCli(): boolean {
  return existsSync(CLI);
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

test('brud_init scaffolds a project and creates .brudos state', { skip: !hasCli() && 'build @brud/cli first' }, async (t) => {
  const root = workspace(t);
  const project = join(root, 'demo');

  const result = await runBrudInit({ path: project, install: false });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.alreadyInitialized, false);
  assert.equal(result.name, 'demo');
  assert.equal(result.guest, false);
  assert.equal(result.kind, false);
  assert.equal(result.packageManager, 'npm');
  assert.equal(result.configWritten, false);
  assert.equal(result.needsFinish, true);
  assert.equal(result.phase, 'scaffolded');

  assert.ok(existsSync(join(project, 'package.json')));
  assert.ok(existsSync(join(project, 'src', 'participants', 'demo', 'index.mjs')));
  assert.equal(existsSync(join(project, 'brud.config.json')), false, 'no kernel is installed in the temp project');

  const stateDir = join(project, '.brudos');
  assert.ok(existsSync(join(stateDir, 'logs')));
  assert.ok(existsSync(join(stateDir, 'cache')));

  const manifest = readJson(join(stateDir, 'manifest.json'));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.name, 'demo');
  assert.equal(manifest.projectPath, project);
  assert.equal(manifest.packageManager, 'npm');
  assert.equal(manifest.kind, false);
  assert.equal(manifest.guest, false);
  assert.equal(manifest.language, null);
  assert.equal(typeof manifest.cliVersion, 'string');
  assert.notEqual(manifest.cliVersion, '');
  assert.equal(typeof manifest.createdAt, 'string');

  const state = readJson(join(stateDir, 'state.json'));
  assert.equal(state.phase, 'scaffolded');
  assert.match(String(state.lastCommand), /init/u);
  const stateResult = state.result as Record<string, unknown>;
  assert.equal(stateResult.configWritten, false);
  assert.equal(stateResult.needsFinish, true);
  assert.ok(Array.isArray(stateResult.files));

  assert.match(readFileSync(join(project, '.gitignore'), 'utf8'), /(^|\n)\.brudos\/(\n|$)/u);
  assert.equal(existsSync(join(project, '.brud')), false, 'the agent never creates or touches .brud');
});

test('brud_init is idempotent for an already initialized project', { skip: !hasCli() && 'build @brud/cli first' }, async (t) => {
  const root = workspace(t);
  const project = join(root, 'again');

  const first = await runBrudInit({ path: project, install: false });
  assert.equal(first.ok, true, first.error?.message);
  const manifestBefore = readFileSync(join(project, '.brudos', 'manifest.json'), 'utf8');

  const second = await runBrudInit({ path: project, install: false });

  assert.equal(second.ok, true, second.error?.message);
  assert.equal(second.alreadyInitialized, true);
  assert.equal(second.name, 'again');
  assert.equal(readFileSync(join(project, '.brudos', 'manifest.json'), 'utf8'), manifestBefore, 'the manifest is not rewritten');

  const gitignore = readFileSync(join(project, '.gitignore'), 'utf8');
  assert.equal(gitignore.match(/\.brudos\//gu)?.length, 1, 'the ignore line is not duplicated');
});

test('brud_init --kind passes the kind flag through', { skip: !hasCli() && 'build @brud/cli first' }, async (t) => {
  const root = workspace(t);
  const project = join(root, 'notes');

  const result = await runBrudInit({ path: project, kind: true, install: false });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.kind, true);
  assert.ok(existsSync(join(project, 'examples', 'notes.brud')));
});

test('brud_init --guest --lang js scaffolds a guest and records the language', { skip: !hasCli() && 'build @brud/cli first' }, async (t) => {
  const root = workspace(t);
  const project = join(root, 'tiny');

  const result = await runBrudInit({ path: project, guest: true, language: 'js', install: false });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.guest, true);
  assert.equal(result.language, 'js');
  assert.ok(existsSync(join(project, 'brud.participant.src.json')));
  assert.equal(existsSync(join(project, 'brud.config.json')), false);

  const manifest = readJson(join(project, '.brudos', 'manifest.json'));
  assert.equal(manifest.guest, true);
  assert.equal(manifest.language, 'js');
});

test('brud_init returns structured errors instead of throwing', async (t) => {
  const root = workspace(t);

  const both = await runBrudInit({ path: join(root, 'x'), kind: true, guest: true });
  assert.equal(both.ok, false);
  assert.equal(both.error?.code, 'MUTUALLY_EXCLUSIVE');

  const language = await runBrudInit({ path: join(root, 'y'), language: 'js' });
  assert.equal(language.ok, false);
  assert.equal(language.error?.code, 'LANGUAGE_REQUIRES_GUEST');

  const manager = await runBrudInit({ path: join(root, 'z'), packageManager: 'pnpm' as never });
  assert.equal(manager.ok, false);
  assert.equal(manager.error?.code, 'UNSUPPORTED_PACKAGE_MANAGER');

  const foreign = join(root, 'occupied');
  mkdirSync(foreign, { recursive: true });
  writeFileSync(join(foreign, 'package.json'), '{}', 'utf8');
  const occupied = await runBrudInit({ path: foreign });
  assert.equal(occupied.ok, false);
  assert.equal(occupied.error?.code, 'PROJECT_NOT_EMPTY');
});

test('brud_init refuses a folder name that normalizes to nothing', async (t) => {
  const root = workspace(t);

  const result = await runBrudInit({ path: join(root, '!!!') });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'INVALID_NAME');
});

test('brud_init tidies a folder name the way brud init does', { skip: !hasCli() && 'build @brud/cli first' }, async (t) => {
  const root = workspace(t);

  const result = await runBrudInit({ path: join(root, 'Bad_Name!'), install: false });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.name, 'bad-name');
  assert.ok(existsSync(join(root, 'Bad_Name!', 'src', 'participants', 'bad-name', 'index.mjs')));
});

test('normalizeName trims hyphen runs without regex backtracking', { timeout: 2000 }, () => {
  assert.equal(normalizeName('--Acme__Notes--'), 'acme-notes');
  assert.equal(normalizeName('-'), '');

  // A long hyphen run used to make /^-+|-+$/ backtrack quadratically.
  const pathological = `a${'-'.repeat(100_000)}b`;
  assert.equal(normalizeName(pathological), pathological);
});

test('brud_init parses the JSON result after npm install output', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'brud-agent-init-npm-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const run = async (args: readonly string[]) => {
    if (args[0] === '--version') {
      return { code: 0, stdout: '0.1.2\n', stderr: '' };
    }
    if (args[0] === 'init') {
      return {
        code: 0,
        stdout: [
          'npm notice created a lockfile',
          'added 42 packages, and audited 43 packages in 2s',
          '{',
          `  "dir": ${JSON.stringify(dir)},`,
          '  "name": "demo",',
          '  "kind": false,',
          '  "files": ["package.json", "brud.config.json"],',
          '  "configWritten": true',
          '}',
          '',
        ].join('\n'),
        stderr: '',
      };
    }
    return { code: 1, stdout: '', stderr: 'unexpected' };
  };

  const result = await runBrudInit({ path: dir, install: true }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.configWritten, true);
  assert.equal(result.phase, 'installed');
  assert.deepEqual(result.files, ['package.json', 'brud.config.json']);
  assert.ok(existsSync(join(dir, '.brudos', 'manifest.json')));
});
