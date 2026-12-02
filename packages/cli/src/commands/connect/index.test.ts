import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { brud } from '../../testing/helpers.js';

const CLI_PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

test('brud connect writes absolute binary and --config paths that work from another cwd', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'brud-connect-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const binDir = join(dir, 'node_modules', '.bin');
  mkdirSync(binDir, { recursive: true });
  const distCli = join(CLI_PKG_ROOT, 'dist', 'cli.js');
  symlinkSync(distCli, join(binDir, 'brud'));

  const brudHome = join(dir, '.brud');
  mkdirSync(brudHome, { recursive: true });
  const mcpConfigPath = join(dir, 'brud.mcp.json');
  writeFileSync(mcpConfigPath, JSON.stringify({ name: 'test-app', home: brudHome }) + '\n', 'utf8');

  const clientConfigPath = join(dir, 'claude_desktop_config.json');
  writeFileSync(clientConfigPath, JSON.stringify({ mcpServers: { existing: { command: 'echo' } } }) + '\n', 'utf8');

  const res = await brud(dir, [
    'connect',
    'claude',
    '--home',
    brudHome,
    '--config-file',
    clientConfigPath,
  ]);
  assert.equal(res.code, 0, res.err);

  const parsed = JSON.parse(readFileSync(clientConfigPath, 'utf8'));
  const entry = parsed.mcpServers?.['test-app'];
  assert.ok(entry, 'mcpServers["test-app"] should be created');
  assert.equal(isAbsolute(entry.command), true, 'command must be absolute');
  const expectedPrefix = process.platform === 'win32' ? [distCli] : [];
  if (process.platform === 'win32') {
    assert.equal(entry.command, process.execPath);
  } else {
    assert.equal(entry.command, join(binDir, 'brud'));
  }
  assert.deepEqual(entry.args, [
    ...expectedPrefix,
    'mcp',
    '--config',
    mcpConfigPath,
    '--home',
    brudHome,
    '--client',
    'claude',
  ]);
  const configArgIndex = entry.args.indexOf('--config') + 1;
  const homeArgIndex = entry.args.indexOf('--home') + 1;
  assert.equal(isAbsolute(entry.args[configArgIndex]), true, '--config must be absolute');
  assert.equal(isAbsolute(entry.args[homeArgIndex]), true, '--home must be absolute');

  // Verify the generated entry executes cleanly when launched from a different cwd (/tmp)
  const check = spawnSync(entry.command, [...expectedPrefix, 'mcp', '--help'], {
    cwd: tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /brud mcp/u);
});
