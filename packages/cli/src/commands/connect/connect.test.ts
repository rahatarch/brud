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

  it('embeds bearer token directly when token file exists (0600, never printed) and falls back to env var when absent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-http-'));
    const ccFile = join(dir, '.mcp.json');
    const ccFallbackFile = join(dir, 'fallback.mcp.json');
    const tokenFile = join(dir, 'mcp-http.token');
    writeFileSync(tokenFile, 'super-secret-token-value\n', { mode: 0o600 });

    let stdout = '';
    let stderr = '';
    const io = {
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      const ccCode = await main(
        ['connect', 'claude-code', '--url', 'http://127.0.0.1:4321/mcp', '--token-file', tokenFile, '--config-file', ccFile],
        io as never,
      );
      assert.equal(ccCode, EXIT.ok, stderr);
      assert.ok(!stdout.includes('super-secret-token-value'), 'Token must never be printed to stdout');
      assert.ok(stdout.includes('Restart claude-code to connect.'));

      const ccParsed = JSON.parse(readFileSync(ccFile, 'utf8')) as {
        mcpServers: { brud: { type: string; url: string; headers: { Authorization: string } } };
      };
      assert.equal(ccParsed.mcpServers.brud.type, 'http');
      assert.equal(ccParsed.mcpServers.brud.url, 'http://127.0.0.1:4321/mcp');
      assert.equal(ccParsed.mcpServers.brud.headers.Authorization, 'Bearer super-secret-token-value');

      const fallbackCode = await main(
        ['connect', 'claude-code', '--url', 'http://127.0.0.1:4321/mcp', '--token-file', join(dir, 'missing.token'), '--config-file', ccFallbackFile],
        io as never,
      );
      assert.equal(fallbackCode, EXIT.ok, stderr);
      const fallbackParsed = JSON.parse(readFileSync(ccFallbackFile, 'utf8')) as {
        mcpServers: { brud: { headers: { Authorization: string } } };
      };
      assert.equal(fallbackParsed.mcpServers.brud.headers.Authorization, 'Bearer ${BRUD_MCP_TOKEN}');

      const desktopConfigFile = join(dir, 'claude_desktop_config.json');
      const desktopCode = await main(
        ['connect', 'claude', '--url', 'http://127.0.0.1:4321/mcp', '--home', join(dir, '.brud'), '--config-file', desktopConfigFile],
        io as never,
      );
      assert.equal(desktopCode, EXIT.ok, stderr);
      const desktopParsed = JSON.parse(readFileSync(desktopConfigFile, 'utf8')) as {
        mcpServers: { brud: { command: string; args: string[] } };
      };
      assert.ok(desktopParsed.mcpServers.brud.command.length > 0);
      assert.deepEqual(desktopParsed.mcpServers.brud.args, [
        ...(desktopParsed.mcpServers.brud.command === 'npx' ? ['@brud/cli'] : []),
        'mcp',
        '--url',
        'http://127.0.0.1:4321/mcp',
        '--home',
        join(dir, '.brud'),
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
