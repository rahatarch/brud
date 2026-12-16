import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { BrudCliRunner } from './brud-cli.js';
import { runBrudCall, runBrudCheck, runBrudConnect, runBrudDoctor, runBrudVerify } from './verify.js';

function project(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'brud-agent-verify-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'src'), { recursive: true });
  return dir;
}

const FINDINGS = [
  { id: 'composition.parse', title: 'The composition parses (2 entries)', status: 'pass' },
  { id: 'composition.boot', title: 'The composition boots', status: 'fail', cause: 'boom', fix: 'fix it' },
];

test('brud_check runs check against the composition and returns the findings', async (t) => {
  const dir = project(t);
  const calls: { args: readonly string[]; cwd: string }[] = [];
  const run: BrudCliRunner = async (args, cwd) => {
    calls.push({ args, cwd });
    return { code: 0, stdout: JSON.stringify({ ok: true, config: join(dir, 'brud.config.json'), findings: FINDINGS.slice(0, 1) }), stderr: '' };
  };

  const result = await runBrudCheck({ path: dir, options: ['router.root=x', 'mode=2'] }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.target, dir);
  assert.equal(result.configPath, join(dir, 'brud.config.json'));
  assert.deepEqual(result.findings, FINDINGS.slice(0, 1));
  assert.deepEqual(calls, [{
    args: ['check', join(dir, 'brud.config.json'), '--json', '--option', 'router.root=x', '--option', 'mode=2'],
    cwd: dir,
  }]);
});

test('brud_check returns findings and ok false when the CLI reports a failure', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async () => ({
    code: 1,
    stdout: JSON.stringify({ ok: false, config: join(dir, 'brud.config.json'), findings: FINDINGS }),
    stderr: '',
  });

  const result = await runBrudCheck({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.cliExitCode, 1);
  assert.deepEqual(result.findings, FINDINGS);
  assert.equal(result.error, undefined);
});

test('brud_check surfaces stderr when the CLI fails without JSON', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async () => ({ code: 1, stdout: '', stderr: 'brud check: PACKAGE_NOT_FOUND missing kernel\n' });

  const result = await runBrudCheck({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'CHECK_FAILED');
  assert.match(result.error?.message ?? '', /PACKAGE_NOT_FOUND/u);
});

test('brud_check rejects unexpected output and missing CLI', async (t) => {
  const dir = project(t);
  const bad = await runBrudCheck({ path: dir }, { run: async () => ({ code: 0, stdout: '{}', stderr: '' }) });
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.code, 'CHECK_OUTPUT_INVALID');

  const missing = await runBrudCheck({ path: dir }, { run: async () => { throw new Error('spawn brud ENOENT'); } });
  assert.equal(missing.ok, false);
  assert.equal(missing.error?.code, 'CLI_NOT_FOUND');
});

test('brud_doctor runs doctor with home and options and returns findings', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const run: BrudCliRunner = async (args) => {
    calls.push([...args]);
    return { code: 0, stdout: JSON.stringify({ ok: true, cwd: dir, findings: FINDINGS.slice(0, 1) }), stderr: '' };
  };

  const result = await runBrudDoctor({ path: dir, home: join(dir, 'daemon-home'), options: ['a=1'] }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(calls[0], ['doctor', join(dir, 'brud.config.json'), '--json', '--home', join(dir, 'daemon-home'), '--option', 'a=1']);
  assert.equal(result.findings.length, 1);
});

test('brud_doctor surfaces a failing CLI without JSON', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async () => ({ code: 1, stdout: '', stderr: 'doctor exploded' });

  const result = await runBrudDoctor({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'DOCTOR_FAILED');
  assert.match(result.error?.message ?? '', /doctor exploded/u);
});

test('brud_call forwards document text and every confirmed flag', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const route = { status: 'success', operations: [{ status: 'success', result: { status: 'success', data: { notes: ['hi'] } } }], dispatched: 1, failed: 0 };
  const run: BrudCliRunner = async (args) => {
    calls.push([...args]);
    return { code: 0, stdout: JSON.stringify(route), stderr: '' };
  };

  const result = await runBrudCall({
    path: dir,
    text: '[BRUD]\n[CALL note add]\n[END]\n[/BRUD]',
    config: 'brud.config.json',
    state: '.brud/state',
    daemon: true,
    tier: 'ai',
    home: join(dir, 'daemon-home'),
    capabilities: ['vault:read', 'vault:write'],
    options: ['a=1'],
  }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.status, 'success');
  assert.equal(result.dispatched, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.operations?.length, 1);
  assert.equal(result.configPath, join(dir, 'brud.config.json'));
  assert.deepEqual(calls[0], [
    'call',
    '[BRUD]\n[CALL note add]\n[END]\n[/BRUD]',
    '--json',
    '--config', 'brud.config.json',
    '--state', '.brud/state',
    '--daemon',
    '--tier', 'ai',
    '--home', join(dir, 'daemon-home'),
    '--cap', 'vault:read',
    '--cap', 'vault:write',
    '--option', 'a=1',
  ]);
});

test('brud_call uses --file instead of positional text', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const run: BrudCliRunner = async (args) => {
    calls.push([...args]);
    return { code: 0, stdout: JSON.stringify({ status: 'success', operations: [], dispatched: 0, failed: 0 }), stderr: '' };
  };

  const result = await runBrudCall({ path: dir, file: 'notes.brud' }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(calls[0], ['call', '--json', '--file', 'notes.brud']);
});

test('brud_call returns the route result with ok false when the route fails', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async () => ({
    code: 1,
    stdout: JSON.stringify({ status: 'failed', operations: [{ status: 'failed', error: 'unknown kind' }], dispatched: 1, failed: 1 }),
    stderr: '',
  });

  const result = await runBrudCall({ path: dir, text: 'doc' }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.status, 'failed');
  assert.equal(result.failed, 1);
  assert.equal(result.cliExitCode, 1);
  assert.equal(result.error, undefined);
});

test('brud_call requires text or file and handles bad output and missing CLI', async (t) => {
  const dir = project(t);
  const empty = await runBrudCall({ path: dir }, { run: async () => ({ code: 0, stdout: '', stderr: '' }) });
  assert.equal(empty.ok, false);
  assert.equal(empty.error?.code, 'CALL_TEXT_REQUIRED');

  const missing = await runBrudCall({ path: dir, text: 'doc' }, { run: async () => { throw new Error('ENOENT'); } });
  assert.equal(missing.ok, false);
  assert.equal(missing.error?.code, 'CLI_NOT_FOUND');

  const invalid = await runBrudCall({ path: dir, text: 'doc' }, { run: async () => ({ code: 0, stdout: '{}', stderr: '' }) });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error?.code, 'CALL_OUTPUT_INVALID');

  const failed = await runBrudCall({ path: dir, text: 'doc' }, { run: async () => ({ code: 2, stdout: '', stderr: 'bad flag' }) });
  assert.equal(failed.ok, false);
  assert.equal(failed.error?.code, 'CALL_FAILED');
  assert.match(failed.error?.message ?? '', /bad flag/u);
});

test('brud_connect forwards the client and confirmed flags and returns the written config', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const run: BrudCliRunner = async (args) => {
    calls.push([...args]);
    return {
      code: 0,
      stdout: JSON.stringify({
        ok: true,
        client: 'cursor',
        mode: 'stdio',
        serverName: 'brud',
        configPath: join(dir, 'mcp.json'),
        backupPath: join(dir, 'mcp.json.bak'),
      }),
      stderr: '',
    };
  };

  const result = await runBrudConnect({
    path: dir,
    client: 'cursor',
    global: true,
    force: true,
    home: join(dir, '.brud'),
    name: 'brud',
    configFile: join(dir, 'mcp.json'),
    url: 'http://127.0.0.1:4321/mcp',
    tokenFile: join(dir, 'token'),
    config: 'brud.config.json',
  }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.client, 'cursor');
  assert.equal(result.mode, 'stdio');
  assert.equal(result.serverName, 'brud');
  assert.equal(result.configPath, join(dir, 'mcp.json'));
  assert.equal(result.backupPath, join(dir, 'mcp.json.bak'));
  assert.deepEqual(calls[0], [
    'connect', 'cursor', '--json',
    '--global',
    '--force',
    '--home', join(dir, '.brud'),
    '--name', 'brud',
    '--config-file', join(dir, 'mcp.json'),
    '--url', 'http://127.0.0.1:4321/mcp',
    '--token-file', join(dir, 'token'),
    '--config', 'brud.config.json',
  ]);
});

test('brud_connect surfaces CLI failures, invalid output, and a missing CLI', async (t) => {
  const dir = project(t);
  const failed = await runBrudConnect({ path: dir, client: 'cursor' }, {
    run: async () => ({ code: 1, stdout: '', stderr: 'brud connect: CONNECT_CONFLICT existing server' }),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error?.code, 'CONNECT_FAILED');
  assert.match(failed.error?.message ?? '', /CONNECT_CONFLICT/u);

  const invalid = await runBrudConnect({ path: dir, client: 'cursor' }, {
    run: async () => ({ code: 0, stdout: '{}', stderr: '' }),
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error?.code, 'CONNECT_OUTPUT_INVALID');

  const missing = await runBrudConnect({ path: dir, client: 'cursor' }, {
    run: async () => { throw new Error('spawn brud ENOENT'); },
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error?.code, 'CLI_NOT_FOUND');
});

test('brud_connect does not require the client config to exist yet', async (t) => {
  const dir = project(t);
  let seenCwd = '';
  const run: BrudCliRunner = async (_args, cwd) => {
    seenCwd = cwd;
    return {
      code: 0,
      stdout: JSON.stringify({ ok: true, client: 'cline', mode: 'stdio', serverName: 'brud', configPath: join(dir, '.cline', 'mcp_settings.json') }),
      stderr: '',
    };
  };

  const result = await runBrudConnect({ path: dir, client: 'cline' }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(seenCwd, dir);
  assert.equal(result.configPath, join(dir, '.cline', 'mcp_settings.json'));
});

const CHECK_PASS = [
  { id: 'composition.parse', title: 'The composition parses', status: 'pass' },
  { id: 'composition.boot', title: 'The composition boots', status: 'pass' },
];

const DOCTOR_PASS = [
  { id: 'node', title: 'Node.js', status: 'pass' },
  { id: 'daemon.home', title: 'Daemon home does not exist yet', status: 'info' },
];

function findingsRunner(
  dir: string,
  check: { code: number; findings: readonly unknown[] },
  doctor: { code: number; findings: readonly unknown[] },
  calls: string[][],
): BrudCliRunner {
  return async (args) => {
    calls.push([...args]);
    if (args[0] === 'check') {
      return { code: check.code, stdout: JSON.stringify({ ok: check.code === 0, config: join(dir, 'brud.config.json'), findings: check.findings }), stderr: '' };
    }
    return { code: doctor.code, stdout: JSON.stringify({ ok: doctor.code === 0, cwd: dir, findings: doctor.findings }), stderr: '' };
  };
}

test('brud_verify passes when both check and doctor pass', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const run = findingsRunner(dir, { code: 0, findings: CHECK_PASS }, { code: 0, findings: DOCTOR_PASS }, calls);

  const result = await runBrudVerify({ path: dir, home: join(dir, 'home'), options: ['a=1'] }, { run });

  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'pass');
  assert.deepEqual(result.failures, []);
  assert.equal(result.target, dir);
  assert.equal(result.configPath, join(dir, 'brud.config.json'));
  assert.equal(result.checks.check.ok, true);
  assert.equal(result.checks.doctor.ok, true);
  assert.equal(result.checks.doctor.findings.length, 2);
  assert.deepEqual(calls, [
    ['check', join(dir, 'brud.config.json'), '--json', '--option', 'a=1'],
    ['doctor', join(dir, 'brud.config.json'), '--json', '--home', join(dir, 'home'), '--option', 'a=1'],
  ]);
});

test('brud_verify fails and surfaces the failure when one check fails', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const run = findingsRunner(
    dir,
    { code: 1, findings: [...CHECK_PASS, { id: 'composition.boot', title: 'The composition boots', status: 'fail', cause: 'boom', fix: 'fix it' }] },
    { code: 0, findings: DOCTOR_PASS },
    calls,
  );

  const result = await runBrudVerify({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.verdict, 'fail');
  assert.equal(result.checks.check.ok, false);
  assert.equal(result.checks.doctor.ok, true);
  assert.deepEqual(result.failures, [{
    source: 'check',
    id: 'composition.boot',
    title: 'The composition boots',
    cause: 'boom',
    fix: 'fix it',
  }]);
});

test('brud_verify collects failures from both check and doctor', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const run = findingsRunner(
    dir,
    { code: 1, findings: [{ id: 'composition.parse', title: 'The composition parses', status: 'fail', cause: 'bad config' }] },
    { code: 1, findings: [{ id: 'kernel', title: '@brud/kernel was not found', status: 'fail', cause: 'missing kernel' }] },
    calls,
  );

  const result = await runBrudVerify({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.verdict, 'fail');
  assert.deepEqual(result.failures.map((failure) => [failure.source, failure.id]), [
    ['check', 'composition.parse'],
    ['doctor', 'kernel'],
  ]);
});

test('brud_verify surfaces a CLI error from one check cleanly', async (t) => {
  const dir = project(t);
  const run: BrudCliRunner = async (args) => {
    if (args[0] === 'check') {
      return { code: 0, stdout: JSON.stringify({ ok: true, config: join(dir, 'brud.config.json'), findings: CHECK_PASS }), stderr: '' };
    }
    return { code: 1, stdout: '', stderr: 'brud doctor: PACKAGE_NOT_FOUND missing kernel\n' };
  };

  const result = await runBrudVerify({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.verdict, 'fail');
  assert.equal(result.checks.check.ok, true);
  assert.equal(result.checks.doctor.error?.code, 'DOCTOR_FAILED');
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0]?.source, 'doctor');
  assert.equal(result.failures[0]?.error?.code, 'DOCTOR_FAILED');
  assert.match(result.failures[0]?.cause ?? '', /PACKAGE_NOT_FOUND/u);
});

test('brud_verify still passes when findings only warn or inform', async (t) => {
  const dir = project(t);
  const calls: string[][] = [];
  const run = findingsRunner(
    dir,
    { code: 0, findings: CHECK_PASS },
    { code: 0, findings: [...DOCTOR_PASS, { id: 'warning', title: 'A warning', status: 'warn' }] },
    calls,
  );

  const result = await runBrudVerify({ path: dir }, { run });

  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'pass');
  assert.deepEqual(result.failures, []);
});
