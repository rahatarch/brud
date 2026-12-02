import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, EXIT } from '../../index.js';

describe('brud connect', () => {
  it('creates timestamped .bak backups and never overwrites existing backups', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-'));
    const configFile = join(dir, 'mcp.json');
    writeFileSync(configFile, JSON.stringify({ mcpServers: { other: { command: 'echo' } } }));

    let stdout = '';
    let stderr = '';
    const io = {
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      const code1 = await main(
        ['connect', 'cursor', '--home', join(dir, '.brud'), '--config-file', configFile, '--json'],
        io as never,
      );
      assert.equal(code1, EXIT.ok, stderr);

      const code2 = await main(
        ['connect', 'cursor', '--home', join(dir, '.brud'), '--config-file', configFile, '--json'],
        io as never,
      );
      assert.equal(code2, EXIT.ok, stderr);

      const backups = readdirSync(dir).filter((f) => f.startsWith('mcp.json.') && f.endsWith('.bak'));
      assert.equal(backups.length, 2, `Expected 2 timestamped backups, got ${backups.join(', ')}`);

      const parsed = JSON.parse(readFileSync(configFile, 'utf8')) as {
        mcpServers: Record<string, { command: string; args: string[] }>;
      };
      assert.ok(parsed.mcpServers.other);
      assert.equal(parsed.mcpServers.brud?.command, 'npx');
      assert.ok(parsed.mcpServers.brud?.args.includes('cursor'));
      assert.ok(JSON.parse(stdout.trim().split('\n')[0] ?? '{}').ok);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
