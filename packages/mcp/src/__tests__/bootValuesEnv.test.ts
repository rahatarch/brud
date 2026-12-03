import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBootOptionsFromEnv } from '../daemonBridge.js';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = resolve(THIS_DIR, '../../dist/cli.js');

describe('BRUD_MCP_BOOT_VALUES boot options file', () => {
  it('returns the parsed JSON object unchanged when BRUD_MCP_BOOT_VALUES points to a valid file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-boot-values-'));
    const filePath = join(dir, 'boot-values.json');
    const expected = {
      'settings.root': join(dir, 'settings'),
      'workspace.root': join(dir, 'workspace'),
      'custom.flag': true,
    };
    writeFileSync(filePath, JSON.stringify(expected));

    const prev = process.env.BRUD_MCP_BOOT_VALUES;
    process.env.BRUD_MCP_BOOT_VALUES = filePath;
    try {
      assert.deepEqual(readBootOptionsFromEnv(), expected);
    } finally {
      if (prev === undefined) {
        delete process.env.BRUD_MCP_BOOT_VALUES;
      } else {
        process.env.BRUD_MCP_BOOT_VALUES = prev;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exits non-zero with a stderr message naming the path when the file is invalid JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-boot-invalid-'));
    const badPath = join(dir, 'invalid-boot.json');
    writeFileSync(badPath, '{not valid json');

    try {
      const result = spawnSync(process.execPath, [CLI_PATH, '--home', dir], {
        env: { ...process.env, BRUD_MCP_BOOT_VALUES: badPath },
        encoding: 'utf8',
        timeout: 10_000,
      });
      assert.notEqual(result.status, 0);
      assert.ok(
        result.stderr.includes(badPath),
        `expected stderr to name "${badPath}", got: ${result.stderr}`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
