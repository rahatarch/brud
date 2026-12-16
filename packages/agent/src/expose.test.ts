import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { BrudCliRunner } from './brud-cli.js';
import { allowListKey, kindFromFile, runBrudListExposed, runBrudWrap } from './expose.js';

const CLI = fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url));

function project(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'brud-agent-expose-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeJudgments(dir: string, judgments: readonly Record<string, unknown>[]): void {
  mkdirSync(join(dir, '.brudos'), { recursive: true });
  writeFileSync(join(dir, '.brudos', 'judgments.json'), JSON.stringify({
    schemaVersion: 1,
    target: dir,
    updatedAt: '2026-12-15T00:00:00.000Z',
    judgments,
  }), 'utf8');
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

test('kindFromFile mirrors the wrap kind word', () => {
  assert.equal(kindFromFile('src/invoice.ts'), 'invoice');
  assert.equal(kindFromFile('src/usersService.ts'), 'usersservice');
  assert.equal(kindFromFile('a/b/Invoice-Service.mjs'), 'invoiceservice');
  assert.equal(allowListKey('listUsers()', 'src/usersService.ts'), 'usersservice.listUsers');
  assert.equal(allowListKey('  ', 'src/x.ts'), null);
});

test('brud_wrap translates expose judgments and invokes the CLI', async (t) => {
  const dir = project(t);
  writeJudgments(dir, [
    { operation: 'openInvoice', file: 'src/invoice.ts', decision: 'expose', reason: 'public API', hash: 'a'.repeat(64) },
    { operation: 'noop', file: 'src/leaf.ts', decision: 'internal', reason: '', hash: 'b'.repeat(64) },
    { operation: 'listUsers()', file: 'src/usersService.ts', decision: 'expose', reason: '', hash: 'c'.repeat(64) },
  ]);

  const calls: { args: readonly string[]; cwd: string }[] = [];
  const run: BrudCliRunner = async (args, cwd) => {
    calls.push({ args, cwd });
    writeFileSync(join(cwd, 'brud.mcp.json'), JSON.stringify({ risk: { 'invoice.openInvoice': 'allow' }, defaultRisk: 'block' }), 'utf8');
    writeFileSync(join(cwd, 'brud.config.json'), JSON.stringify({ services: [{ path: './brudos/x.participant.js', official: true }] }), 'utf8');
    return { code: 0, stdout: JSON.stringify({ target: cwd, mcp: join(cwd, 'brud.mcp.json'), compiled: 1 }), stderr: '' };
  };

  const result = await runBrudWrap({ path: dir }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.exposedCount, 2);
  assert.equal(result.noOp, false);
  const allowListPath = join(dir, '.brudos', 'wrap-allow-list.json');
  assert.equal(result.allowListPath, allowListPath);
  assert.deepEqual(readJson(allowListPath), ['invoice.openInvoice', 'usersservice.listUsers']);
  assert.equal(result.mcpConfigPath, join(dir, 'brud.mcp.json'));
  assert.deepEqual(params(calls), [{
    args: ['wrap', '.', '--mcp', '--allow-list', allowListPath, '--json'],
    cwd: dir,
  }]);
  assert.deepEqual(result.cliSummary, { target: dir, mcp: join(dir, 'brud.mcp.json'), compiled: 1 });
});

function params(calls: readonly { args: readonly string[]; cwd: string }[]): unknown[] {
  return calls.map((call) => ({ args: [...call.args], cwd: call.cwd }));
}

test('brud_wrap is a clean no-op when nothing is marked expose', async (t) => {
  const dir = project(t);
  writeJudgments(dir, [
    { operation: 'noop', file: 'src/leaf.ts', decision: 'internal', reason: '', hash: 'b'.repeat(64) },
  ]);

  let called = 0;
  const run: BrudCliRunner = async () => {
    called += 1;
    return { code: 0, stdout: '{}', stderr: '' };
  };

  const result = await runBrudWrap({ path: dir }, { run });

  assert.equal(result.ok, true);
  assert.equal(result.noOp, true);
  assert.equal(result.exposedCount, 0);
  assert.equal(result.allowListPath, null);
  assert.equal(called, 0);
  assert.equal(existsSync(join(dir, '.brudos', 'wrap-allow-list.json')), false);
});

test('brud_wrap reports a missing judgment file without running the CLI', async (t) => {
  const dir = project(t);
  let called = 0;
  const run: BrudCliRunner = async () => {
    called += 1;
    return { code: 0, stdout: '{}', stderr: '' };
  };

  const result = await runBrudWrap({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'NOT_JUDGED');
  assert.equal(called, 0);
});

test('brud_wrap surfaces a CLI failure', async (t) => {
  const dir = project(t);
  writeJudgments(dir, [
    { operation: 'openInvoice', file: 'src/invoice.ts', decision: 'expose', reason: '', hash: 'a'.repeat(64) },
  ]);

  const run: BrudCliRunner = async () => ({ code: 1, stdout: '', stderr: 'wrap exploded' });
  const result = await runBrudWrap({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'WRAP_FAILED');
  assert.match(result.error?.message ?? '', /wrap exploded/u);
  assert.equal(result.cliExitCode, 1);
});

test('brud_list_exposed reports the written config and composition', async (t) => {
  const dir = project(t);
  writeFileSync(join(dir, 'brud.mcp.json'), JSON.stringify({
    risk: {
      'invoice.openInvoice': 'allow',
      'invoice.void': 'block',
      '*.purge': 'ask',
    },
    defaultRisk: 'ask',
    expose: ['invoice.*'],
    hide: ['invoice.void'],
  }), 'utf8');
  writeFileSync(join(dir, 'brud.config.json'), JSON.stringify({
    services: [
      { path: './brudos/x.participant.js', official: true },
      { path: 'kernel:serviceModules/router.js', official: true },
    ],
  }), 'utf8');

  const result = await runBrudListExposed({ path: dir });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.defaultRisk, 'ask');
  assert.deepEqual(result.expose, ['invoice.*']);
  assert.deepEqual(result.hide, ['invoice.void']);
  assert.deepEqual(result.entries, [
    { key: '*.purge', kind: '*', operation: 'purge', toolName: null, risk: 'ask', exposed: true },
    { key: 'invoice.openInvoice', kind: 'invoice', operation: 'openInvoice', toolName: 'invoice_openInvoice', risk: 'allow', exposed: true },
    { key: 'invoice.void', kind: 'invoice', operation: 'void', toolName: 'invoice_void', risk: 'block', exposed: false },
  ]);
  assert.equal(result.composition?.services.length, 2);
});

test('brud_list_exposed reports a missing brud.mcp.json', async (t) => {
  const dir = project(t);

  const result = await runBrudListExposed({ path: dir });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'NOT_WRAPPED');
});

test('brud_wrap end-to-end matches the compiler kind name', { skip: !existsSync(CLI) && 'build @brud/cli first' }, async (t) => {
  const dir = project(t);
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'src', 'invoice.ts'), 'export function openInvoice(id: string): string { return id; }\n', 'utf8');
  writeJudgments(dir, [
    { operation: 'openInvoice', file: 'src/invoice.ts', decision: 'expose', reason: 'public API', hash: 'a'.repeat(64) },
  ]);

  const previous = process.env.BRUD_CLI_PATH;
  process.env.BRUD_CLI_PATH = CLI;
  t.after(() => {
    if (previous === undefined) {
      delete process.env.BRUD_CLI_PATH;
    } else {
      process.env.BRUD_CLI_PATH = previous;
    }
  });

  const result = await runBrudWrap({ path: dir });

  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(readJson(join(dir, '.brudos', 'wrap-allow-list.json')), ['invoice.openInvoice']);

  const mcp = readJson(join(dir, 'brud.mcp.json')) as { risk: Record<string, string>; defaultRisk: string };
  assert.deepEqual(Object.keys(mcp.risk), ['invoice.openInvoice']);
  assert.equal(mcp.defaultRisk, 'block');

  // The compiler's own generated participant is the ground truth for kind and operation.
  const generation = readFileSync(join(dir, 'brudos', 'current'), 'utf8').trim();
  const generated = readFileSync(join(dir, 'brudos', 'generations', generation, 'src', 'invoice.participant.js'), 'utf8');
  assert.match(generated, /kind: 'invoice'/u);
  assert.match(generated, /'openInvoice':/u);

  const listed = await runBrudListExposed({ path: dir });
  assert.equal(listed.ok, true, listed.error?.message);
  assert.deepEqual(listed.entries.map((entry) => entry.key), ['invoice.openInvoice']);
  assert.equal(listed.entries[0]?.toolName, 'invoice_openInvoice');
});
