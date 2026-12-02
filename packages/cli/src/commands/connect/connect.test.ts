import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, EXIT } from '../../index.js';
import { resolveStdioCommand } from './index.js';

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

  it('uses sanitized name from brud.mcp.json, falls back to brud, supports --name override, prevents cross-app collisions, and migrates matching brud entry', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-names-'));
    const appDir = join(dir, 'cresco-app');
    const appHome = join(appDir, '.brud');
    const otherHome = join(dir, 'other-app', '.brud');
    const cfgFile = join(dir, 'claude_desktop_config.json');
    mkdirSync(appHome, { recursive: true });
    mkdirSync(otherHome, { recursive: true });
    writeFileSync(join(appDir, 'brud.mcp.json'), JSON.stringify({ name: 'Cresco Ledger!' }));

    // Pre-existing "brud" entry pointing to the SAME app (should be migrated away)
    writeFileSync(cfgFile, JSON.stringify({
      mcpServers: {
        brud: { command: 'npx', args: ['@brud/cli', 'mcp', '--home', appHome, '--client', 'claude'] },
        unrelated: { command: 'node', args: ['other-server.js'] },
      },
    }));

    const makeIo = (cwd?: string) => {
      const state = { stdout: '', stderr: '' };
      return {
        state,
        io: {
          cwd,
          out: (s: string) => { state.stdout += s; },
          err: (s: string) => { state.stderr += s; },
          in: process.stdin,
          isTty: false,
        },
      };
    };

    try {
      // 1. Key from config name (sanitized) + migration removes matching "brud" entry after backup
      const run1 = makeIo(appDir);
      const code1 = await main(
        ['connect', 'claude', '--url', 'http://127.0.0.1:4111/mcp', '--home', appHome, '--config-file', cfgFile],
        run1.io as never,
      );
      assert.equal(code1, EXIT.ok, run1.state.stderr);
      const after1 = JSON.parse(readFileSync(cfgFile, 'utf8')) as { mcpServers: Record<string, unknown> };
      assert.ok(after1.mcpServers['Cresco-Ledger'], 'Expected sanitized key Cresco-Ledger');
      assert.equal(after1.mcpServers.brud, undefined, 'Expected matching old brud entry to be migrated away');
      assert.ok(after1.mcpServers.unrelated, 'Unrelated entries must remain untouched');
      const backups = readdirSync(dir).filter((f) => f.startsWith('claude_desktop_config.json.') && f.endsWith('.bak'));
      assert.equal(backups.length, 1);

      // 2. Collision with a different app/home refuses to overwrite and suggests --name <other>
      const run2 = makeIo(appDir);
      const code2 = await main(
        ['connect', 'claude', '--url', 'http://127.0.0.1:4222/mcp', '--home', otherHome, '--config-file', cfgFile],
        run2.io as never,
      );
      assert.equal(code2, EXIT.failure);
      assert.ok(run2.state.stderr.includes('--name'), `Expected --name suggestion, got: ${run2.state.stderr}`);
      const after2 = JSON.parse(readFileSync(cfgFile, 'utf8')) as {
        mcpServers: Record<string, { args: string[] }>;
      };
      assert.ok(after2.mcpServers['Cresco-Ledger']?.args.includes(appHome), 'Existing entry must not be overwritten');

      // 3. --name override resolves collision cleanly
      const run3 = makeIo(appDir);
      const code3 = await main(
        ['connect', 'claude', '--url', 'http://127.0.0.1:4222/mcp', '--home', otherHome, '--name', 'other-cresco', '--config-file', cfgFile],
        run3.io as never,
      );
      assert.equal(code3, EXIT.ok, run3.state.stderr);
      const after3 = JSON.parse(readFileSync(cfgFile, 'utf8')) as { mcpServers: Record<string, unknown> };
      assert.ok(after3.mcpServers['Cresco-Ledger']);
      assert.ok(after3.mcpServers['other-cresco']);

      // 4. Fallback to "brud" when no brud.mcp.json exists (and does NOT remove a different app's entry)
      const fallbackDir = join(dir, 'no-config-app');
      mkdirSync(fallbackDir, { recursive: true });
      const fallbackCfg = join(dir, 'fallback-claude.json');
      const run4 = makeIo(fallbackDir);
      const code4 = await main(
        ['connect', 'claude', '--url', 'http://127.0.0.1:4333/mcp', '--home', join(fallbackDir, '.brud'), '--config-file', fallbackCfg],
        run4.io as never,
      );
      assert.equal(code4, EXIT.ok, run4.state.stderr);
      const after4 = JSON.parse(readFileSync(fallbackCfg, 'utf8')) as { mcpServers: Record<string, unknown> };
      assert.ok(after4.mcpServers.brud, 'Expected fallback key "brud" when no brud.mcp.json exists');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves node + cli.js and brud.cmd properly for Windows stdio entries', () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-win-'));
    const binDir = join(dir, 'node_modules', '.bin');
    const distDir = join(dir, 'dist');
    mkdirSync(binDir, { recursive: true });
    mkdirSync(distDir, { recursive: true });

    try {
      const cliJs = join(distDir, 'cli.js');
      writeFileSync(cliJs, '// cli entry\n');

      // Without installed @brud/cli, cli.js on win32 uses process.execPath + [cliJs]
      const viaNode = resolveStdioCommand(dir, 'win32', cliJs);
      assert.equal(viaNode.command, process.execPath);
      assert.deepEqual(viaNode.prefixArgs, [cliJs]);

      // With .bin/brud.cmd present and non-.js argv1, win32 resolves brud.cmd
      const brudCmd = join(binDir, 'brud.cmd');
      writeFileSync(brudCmd, '@echo off\n');
      const viaCmd = resolveStdioCommand(dir, 'win32', undefined);
      assert.equal(viaCmd.command, brudCmd);
      assert.deepEqual(viaCmd.prefixArgs, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
