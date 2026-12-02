import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('daemon exits cleanly when --parent-pid refers to a non-existent parent', async () => {
  const home = mkdtempSync(join(tmpdir(), 'brud-parent-lifetime-'));
  const cfgPath = join(home, 'brud.config.json');
  writeFileSync(cfgPath, JSON.stringify({ services: [] }));
  writeFileSync(join(home, 'daemon.json'), JSON.stringify({ composition: cfgPath }));
  try {
    const cliPath = join(__dirname, '..', '..', 'dist', 'cli.js');
    const child = spawn(
      process.execPath,
      [cliPath, '--home', home, '--foreground', '--parent-pid', '999999'],
      { stdio: 'ignore' },
    );

    const exitCode = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('Daemon did not exit within 5s for dead parent PID'));
      }, 5_000);
      child.once('exit', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });

    assert.equal(exitCode, 0);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
