import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, EXIT } from '../../index.js';
import { resolveClientConfigPath, resolveStdioCommand } from './index.js';

const CLI_VERSION = (JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string }).version;

describe('brud connect', () => {
  it('creates timestamped .bak backups and never overwrites existing backups', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-'));
    const configFile = join(dir, 'mcp.json');
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(configFile, JSON.stringify({ mcpServers: { other: { command: 'echo' } } }));

    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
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

  it('writes env-var references (never token values) for claude-code, cursor, and windsurf even when token file exists, and keeps claude relay unchanged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-http-'));
    const ccFile = join(dir, '.mcp.json');
    const cursorFile = join(dir, 'cursor.mcp.json');
    const windsurfFile = join(dir, 'windsurf.mcp.json');
    const ccNoEnvFile = join(dir, 'no-env.mcp.json');
    const tokenFile = join(dir, 'mcp-http.token');
    const secret = 'super-secret-token-value';
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(tokenFile, `${secret}\n`, { mode: 0o600 });

    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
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
      assert.ok(!stdout.includes(secret), 'Token must never be printed to stdout');
      assert.ok(stdout.includes(tokenFile), 'Output should include token file path');
      assert.ok(stdout.includes('BRUD_MCP_TOKEN'), 'Output should instruct user to set BRUD_MCP_TOKEN');

      const ccRaw = readFileSync(ccFile, 'utf8');
      assert.ok(!ccRaw.includes(secret), 'claude-code config must never contain token value');
      const ccParsed = JSON.parse(ccRaw) as {
        mcpServers: { brud: { type: string; url: string; headers: { Authorization: string } } };
      };
      assert.equal(ccParsed.mcpServers.brud.type, 'http');
      assert.equal(ccParsed.mcpServers.brud.url, 'http://127.0.0.1:4321/mcp');
      assert.equal(ccParsed.mcpServers.brud.headers.Authorization, 'Bearer ${BRUD_MCP_TOKEN}');

      const cursorCode = await main(
        ['connect', 'cursor', '--url', 'http://127.0.0.1:4321/mcp', '--token-file', tokenFile, '--config-file', cursorFile],
        io as never,
      );
      assert.equal(cursorCode, EXIT.ok, stderr);
      const cursorRaw = readFileSync(cursorFile, 'utf8');
      assert.ok(!cursorRaw.includes(secret), 'cursor config must never contain token value');
      const cursorParsed = JSON.parse(cursorRaw) as {
        mcpServers: { brud: { url: string; headers: { Authorization: string } } };
      };
      assert.equal(cursorParsed.mcpServers.brud.url, 'http://127.0.0.1:4321/mcp');
      assert.equal(cursorParsed.mcpServers.brud.headers.Authorization, 'Bearer ${env:BRUD_MCP_TOKEN}');

      const windsurfCode = await main(
        ['connect', 'windsurf', '--url', 'http://127.0.0.1:4321/mcp', '--token-file', tokenFile, '--config-file', windsurfFile],
        io as never,
      );
      assert.equal(windsurfCode, EXIT.ok, stderr);
      const windsurfRaw = readFileSync(windsurfFile, 'utf8');
      assert.ok(!windsurfRaw.includes(secret), 'windsurf config must never contain token value');
      const windsurfParsed = JSON.parse(windsurfRaw) as {
        mcpServers: { brud: { serverUrl: string; headers: { Authorization: string } } };
      };
      assert.equal(windsurfParsed.mcpServers.brud.serverUrl, 'http://127.0.0.1:4321/mcp');
      assert.equal(windsurfParsed.mcpServers.brud.headers.Authorization, 'Bearer ${env:BRUD_MCP_TOKEN}');

      const prevEnv = process.env.BRUD_MCP_TOKEN;
      delete process.env.BRUD_MCP_TOKEN;
      try {
        stdout = '';
        const noEnvCode = await main(
          ['connect', 'claude-code', '--url', 'http://127.0.0.1:4321/mcp', '--token-file', join(dir, 'missing.token'), '--config-file', ccNoEnvFile],
          io as never,
        );
        assert.equal(noEnvCode, EXIT.ok, stderr);
        assert.ok(stdout.includes('BRUD_MCP_TOKEN'));
        const noEnvParsed = JSON.parse(readFileSync(ccNoEnvFile, 'utf8')) as {
          mcpServers: { brud: { headers: { Authorization: string } } };
        };
        assert.equal(noEnvParsed.mcpServers.brud.headers.Authorization, 'Bearer ${BRUD_MCP_TOKEN}');
      } finally {
        if (prevEnv !== undefined) {
          process.env.BRUD_MCP_TOKEN = prevEnv;
        }
      }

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
        ...(desktopParsed.mcpServers.brud.command === 'npx' ? ['-y', `@brud/cli@${CLI_VERSION}`] : []),
        'mcp',
        '--url',
        'http://127.0.0.1:4321/mcp',
        '--home',
        join(dir, '.brud'),
      ]);
      assert.ok(!stdout.includes(secret), 'Token must never appear in any command output');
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
      mkdirSync(join(fallbackDir, '.brud'), { recursive: true });
      writeFileSync(join(fallbackDir, 'brud.config.json'), '{}\n');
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

  it('refuses connect in a folder with no BrudOS app and writes nothing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-empty-'));
    const clientCfg = join(dir, 'claude_desktop_config.json');
    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      const code = await main(
        ['connect', 'claude', '--config-file', clientCfg],
        io as never,
      );
      assert.equal(code, EXIT.failure);
      assert.equal(
        stderr.trim(),
        'No BrudOS app found in this folder. Run `npx -y @brud/cli init` to create one, then run connect again.',
      );
      assert.equal(stdout, '');
      const { existsSync } = await import('node:fs');
      assert.equal(existsSync(clientCfg), false, 'Client config must not be created when no app exists');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it(`uses stable npx @brud/cli@${CLI_VERSION} command when cwd is inside tmpdir()`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-win-'));
    try {
      const resolved = resolveStdioCommand(dir, 'win32', join(dir, 'dist', 'cli.js'));
      assert.equal(resolved.command, 'npx');
      assert.deepEqual(resolved.prefixArgs, ['-y', `@brud/cli@${CLI_VERSION}`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('connect antigravity writes workspace .agents/mcp_config.json, backs up existing config, and resolves global path across platforms', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-antigravity-'));
    const brudHome = join(dir, '.brud');
    mkdirSync(brudHome, { recursive: true });
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(join(dir, 'brud.mcp.json'), JSON.stringify({ name: 'my-antigravity-app' }));

    const workspaceCfg = join(dir, '.agents', 'mcp_config.json');
    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      // 1. Default workspace-level write creates .agents/mcp_config.json
      const code1 = await main(
        ['connect', 'antigravity', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code1, EXIT.ok, stderr);

      const parsed1 = JSON.parse(readFileSync(workspaceCfg, 'utf8')) as {
        mcpServers: Record<string, { command: string; args: string[] }>;
      };
      assert.equal(parsed1.mcpServers['my-antigravity-app']?.command, 'npx');
      assert.ok(parsed1.mcpServers['my-antigravity-app']?.args.includes('antigravity'));
      assert.equal(JSON.parse(stdout.trim()).configPath, workspaceCfg);

      // 2. Existing config is backed up (.bak) and unrelated servers are preserved
      const existingRaw = JSON.parse(readFileSync(workspaceCfg, 'utf8')) as { mcpServers: Record<string, unknown> };
      existingRaw.mcpServers.existing = { command: 'echo', args: ['hi'] };
      writeFileSync(workspaceCfg, JSON.stringify(existingRaw, null, 2));

      stdout = '';
      const code2 = await main(
        ['connect', 'antigravity', '--url', 'http://127.0.0.1:4321/mcp', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code2, EXIT.ok, stderr);

      const backups = readdirSync(join(dir, '.agents')).filter((f) => f.startsWith('mcp_config.json.') && f.endsWith('.bak'));
      assert.equal(backups.length, 1, `Expected 1 timestamped backup, got ${backups.join(', ')}`);

      const parsed2 = JSON.parse(readFileSync(workspaceCfg, 'utf8')) as {
        mcpServers: Record<string, { command?: string; serverUrl?: string; headers?: { Authorization: string } }>;
      };
      assert.ok(parsed2.mcpServers.existing, 'Existing mcpServers entry must be preserved');
      assert.equal(parsed2.mcpServers['my-antigravity-app']?.serverUrl, 'http://127.0.0.1:4321/mcp');
      assert.equal(parsed2.mcpServers['my-antigravity-app']?.headers?.Authorization, 'Bearer ${env:BRUD_MCP_TOKEN}');

      // 3. Cross-platform path resolution for workspace and --global
      assert.equal(resolveClientConfigPath('antigravity', 'linux', '/home/alice', '/proj', false), join('/proj', '.agents', 'mcp_config.json'));
      assert.equal(resolveClientConfigPath('antigravity', 'linux', '/home/alice', '/proj', true), join('/home/alice', '.gemini', 'config', 'mcp_config.json'));
      assert.equal(resolveClientConfigPath('antigravity', 'darwin', '/Users/alice', '/proj', true), join('/Users/alice', '.gemini', 'config', 'mcp_config.json'));
      assert.equal(resolveClientConfigPath('antigravity', 'win32', 'C:\\Users\\alice', 'C:\\proj', true), join('C:\\Users\\alice', '.gemini', 'config', 'mcp_config.json'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('connect kilo writes ./.kilo/kilo.json or ./kilo.json with local/remote mcp entries, backs up existing config, and resolves global path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-kilo-'));
    const brudHome = join(dir, '.brud');
    mkdirSync(brudHome, { recursive: true });
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(join(dir, 'brud.mcp.json'), JSON.stringify({ name: 'kilo-app' }));

    const defaultKiloCfg = join(dir, '.kilo', 'kilo.json');
    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      // 1. Default workspace write creates ./.kilo/kilo.json with local flattened command
      const code1 = await main(
        ['connect', 'kilo', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code1, EXIT.ok, stderr);

      const parsed1 = JSON.parse(readFileSync(defaultKiloCfg, 'utf8')) as {
        mcp: Record<string, { type: string; command: string[]; enabled: boolean }>;
      };
      assert.equal(parsed1.mcp['kilo-app']?.type, 'local');
      assert.equal(parsed1.mcp['kilo-app']?.enabled, true);
      assert.equal(parsed1.mcp['kilo-app']?.command[0], 'npx');
      assert.ok(parsed1.mcp['kilo-app']?.command.includes('kilo'));
      assert.equal(JSON.parse(stdout.trim()).configPath, defaultKiloCfg);

      // 2. Existing ./kilo.json takes precedence, creates .bak backup, preserves existing mcp entries, and supports remote HTTP
      const rootKiloCfg = join(dir, 'kilo.json');
      writeFileSync(rootKiloCfg, JSON.stringify({
        mcp: { existing: { type: 'local', command: ['echo', 'ok'], enabled: true } },
      }, null, 2));

      stdout = '';
      const code2 = await main(
        ['connect', 'kilo', '--url', 'http://127.0.0.1:4321/mcp', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code2, EXIT.ok, stderr);

      const backups = readdirSync(dir).filter((f) => f.startsWith('kilo.json.') && f.endsWith('.bak'));
      assert.equal(backups.length, 1, `Expected 1 timestamped backup, got ${backups.join(', ')}`);

      const parsed2 = JSON.parse(readFileSync(rootKiloCfg, 'utf8')) as {
        mcp: Record<string, { type: string; url?: string; headers?: { Authorization: string }; enabled: boolean }>;
      };
      assert.ok(parsed2.mcp.existing, 'Existing mcp entry must be preserved');
      assert.equal(parsed2.mcp['kilo-app']?.type, 'remote');
      assert.equal(parsed2.mcp['kilo-app']?.url, 'http://127.0.0.1:4321/mcp');
      assert.equal(parsed2.mcp['kilo-app']?.headers?.Authorization, 'Bearer ${env:BRUD_MCP_TOKEN}');
      assert.equal(parsed2.mcp['kilo-app']?.enabled, true);

      // 3. Global path resolution across platforms
      const prevXdg = process.env.XDG_CONFIG_HOME;
      const prevAppData = process.env.APPDATA;
      delete process.env.XDG_CONFIG_HOME;
      delete process.env.APPDATA;
      try {
        assert.equal(resolveClientConfigPath('kilo', 'linux', '/home/alice', dir, true), join('/home/alice', '.config', 'kilo', 'kilo.json'));
        assert.equal(resolveClientConfigPath('kilo', 'darwin', '/Users/alice', dir, true), join('/Users/alice', '.config', 'kilo', 'kilo.json'));
        assert.equal(resolveClientConfigPath('kilo', 'win32', 'C:\\Users\\alice', dir, true), join('C:\\Users\\alice', '.config', 'kilo', 'kilo.json'));
      } finally {
        if (prevXdg !== undefined) process.env.XDG_CONFIG_HOME = prevXdg;
        if (prevAppData !== undefined) process.env.APPDATA = prevAppData;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('connect hermes writes YAML under mcp_servers:, preserves existing keys and servers, creates .bak backups, and resolves global path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-hermes-'));
    const brudHome = join(dir, '.brud');
    mkdirSync(brudHome, { recursive: true });
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(join(dir, 'brud.mcp.json'), JSON.stringify({ name: 'hermes-app' }));

    const configYamlPath = join(dir, 'config.yaml');
    writeFileSync(
      configYamlPath,
      [
        'model:',
        '  provider: openrouter',
        '  name: anthropic/claude-sonnet-4',
        '',
        'mcp_servers:',
        '  existing_tool:',
        '    command: "echo"',
        '    args:',
        '      - "hello"',
        '',
        'terminal:',
        '  timeout: 60',
        '',
      ].join('\n'),
      'utf8',
    );

    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      // 1. Local stdio write to ./config.yaml preserves top-level keys and existing_tool, creates .bak backup
      const code1 = await main(
        ['connect', 'hermes', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code1, EXIT.ok, stderr);
      assert.equal(JSON.parse(stdout.trim()).configPath, configYamlPath);

      const yaml1 = readFileSync(configYamlPath, 'utf8');
      assert.match(yaml1, /provider: openrouter/);
      assert.match(yaml1, /timeout: 60/);
      assert.match(yaml1, /existing_tool:/);
      assert.match(yaml1, /hermes-app:/);
      assert.match(yaml1, /command: "npx"/);
      assert.match(yaml1, /- "hermes"/);

      // 2. Remote HTTP write (--url) updates entry with url: and headers:, creates second .bak backup
      stdout = '';
      const code2 = await main(
        ['connect', 'hermes', '--url', 'http://127.0.0.1:4321/mcp', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code2, EXIT.ok, stderr);

      const backups = readdirSync(dir).filter((f) => f.startsWith('config.yaml.') && f.endsWith('.bak'));
      assert.equal(backups.length, 2, `Expected 2 timestamped backups, got ${backups.join(', ')}`);

      const yaml2 = readFileSync(configYamlPath, 'utf8');
      assert.match(yaml2, /url: "http:\/\/127\.0\.0\.1:4321\/mcp"/);
      assert.match(yaml2, /Authorization: "Bearer \$\{env:BRUD_MCP_TOKEN\}"/);
      assert.match(yaml2, /existing_tool:/);

      // 3. Path resolution for .hermes/ and --global
      const dotHermesDir = join(dir, 'with-dot-hermes');
      mkdirSync(join(dotHermesDir, '.hermes'), { recursive: true });
      assert.equal(resolveClientConfigPath('hermes', 'linux', '/home/alice', dotHermesDir, false), join(dotHermesDir, '.hermes', 'config.yaml'));
      assert.equal(resolveClientConfigPath('hermes', 'linux', '/home/alice', dir, true), join('/home/alice', '.hermes', 'config.yaml'));
      assert.equal(resolveClientConfigPath('hermes', 'win32', 'C:\\Users\\alice', dir, true), join('C:\\Users\\alice', '.hermes', 'config.yaml'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('connect zed writes .zed/settings.json under context_servers, preserves unrelated settings, backs up existing config, and resolves global paths', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-zed-'));
    const brudHome = join(dir, '.brud');
    mkdirSync(brudHome, { recursive: true });
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(join(dir, 'brud.mcp.json'), JSON.stringify({ name: 'zed-app' }));

    const zedSettingsPath = join(dir, '.zed', 'settings.json');
    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      // 1. Default workspace write creates .zed/settings.json under context_servers
      const code1 = await main(
        ['connect', 'zed', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code1, EXIT.ok, stderr);
      assert.equal(JSON.parse(stdout.trim()).configPath, zedSettingsPath);

      const parsed1 = JSON.parse(readFileSync(zedSettingsPath, 'utf8')) as {
        context_servers: Record<string, { command: string; args: string[]; env: Record<string, string> }>;
      };
      assert.equal(parsed1.context_servers['zed-app']?.command, 'npx');
      assert.ok(parsed1.context_servers['zed-app']?.args.includes('zed'));
      assert.deepEqual(parsed1.context_servers['zed-app']?.env, {});

      // 2. Existing settings.json creates .bak backup, preserves unrelated settings + servers, and supports remote HTTP
      writeFileSync(zedSettingsPath, JSON.stringify({
        theme: 'One Dark',
        tab_size: 2,
        context_servers: {
          existing_server: { command: 'echo', args: ['hi'] },
        },
      }, null, 2));

      stdout = '';
      const code2 = await main(
        ['connect', 'zed', '--url', 'http://127.0.0.1:4321/mcp', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code2, EXIT.ok, stderr);

      const backups = readdirSync(join(dir, '.zed')).filter((f) => f.startsWith('settings.json.') && f.endsWith('.bak'));
      assert.equal(backups.length, 1, `Expected 1 timestamped backup, got ${backups.join(', ')}`);

      const parsed2 = JSON.parse(readFileSync(zedSettingsPath, 'utf8')) as {
        theme: string;
        tab_size: number;
        context_servers: Record<string, { url?: string; headers?: { Authorization: string }; command?: string }>;
      };
      assert.equal(parsed2.theme, 'One Dark');
      assert.equal(parsed2.tab_size, 2);
      assert.ok(parsed2.context_servers.existing_server, 'Existing context_servers entry must be preserved');
      assert.equal(parsed2.context_servers['zed-app']?.url, 'http://127.0.0.1:4321/mcp');
      assert.equal(parsed2.context_servers['zed-app']?.headers?.Authorization, 'Bearer ${env:BRUD_MCP_TOKEN}');

      // 3. Cross-platform --global path resolution
      const prevXdg = process.env.XDG_CONFIG_HOME;
      const prevAppData = process.env.APPDATA;
      delete process.env.XDG_CONFIG_HOME;
      delete process.env.APPDATA;
      try {
        assert.equal(resolveClientConfigPath('zed', 'darwin', '/Users/alice', dir, true), join('/Users/alice', 'Library', 'Application Support', 'Zed', 'settings.json'));
        assert.equal(resolveClientConfigPath('zed', 'linux', '/home/alice', dir, true), join('/home/alice', '.config', 'zed', 'settings.json'));
        assert.equal(resolveClientConfigPath('zed', 'win32', 'C:\\Users\\alice', dir, true), join('C:\\Users\\alice', 'AppData', 'Roaming', 'Zed', 'settings.json'));
      } finally {
        if (prevXdg !== undefined) process.env.XDG_CONFIG_HOME = prevXdg;
        if (prevAppData !== undefined) process.env.APPDATA = prevAppData;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('connect dsh (and deepseek alias) writes YAML plugin list to harness.yaml, preserves existing items, backs up existing config, and resolves global path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-dsh-'));
    const brudHome = join(dir, '.brud');
    mkdirSync(brudHome, { recursive: true });
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(join(dir, 'brud.mcp.json'), JSON.stringify({ name: 'dsh-app' }));

    const harnessYamlPath = join(dir, 'harness.yaml');
    writeFileSync(
      harnessYamlPath,
      [
        '# DeepSeek Harness plugins',
        '- id: existing-plugin',
        '  name: "@deepseek-ai/some-plugin"',
        '  config:',
        '    enabled: true',
        '',
      ].join('\n'),
      'utf8',
    );

    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      // 1. connect dsh writes stdio entry to ./harness.yaml while preserving comments and existing items
      const code1 = await main(
        ['connect', 'dsh', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code1, EXIT.ok, stderr);
      assert.equal(JSON.parse(stdout.trim()).configPath, harnessYamlPath);

      const yaml1 = readFileSync(harnessYamlPath, 'utf8');
      assert.match(yaml1, /# DeepSeek Harness plugins/);
      assert.match(yaml1, /- id: existing-plugin/);
      assert.match(yaml1, /- id: "mcp-dsh-app"/);
      assert.match(yaml1, /name: '@deepseek-ai\/dsh-mcp-client'/);
      assert.match(yaml1, /transport: stdio/);
      assert.match(yaml1, /command: "npx"/);
      assert.match(yaml1, /- "dsh"/);

      // 2. connect deepseek alias updates existing mcp-dsh-app entry to streamable-http and creates .bak backup
      stdout = '';
      const code2 = await main(
        ['connect', 'deepseek', '--url', 'http://127.0.0.1:4321/mcp', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code2, EXIT.ok, stderr);

      const backups = readdirSync(dir).filter((f) => f.startsWith('harness.yaml.') && f.endsWith('.bak'));
      assert.equal(backups.length, 2, `Expected 2 timestamped backups, got ${backups.join(', ')}`);

      const yaml2 = readFileSync(harnessYamlPath, 'utf8');
      assert.match(yaml2, /- id: existing-plugin/);
      assert.match(yaml2, /transport: streamable-http/);
      assert.match(yaml2, /url: "http:\/\/127\.0\.0\.1:4321\/mcp"/);
      assert.match(yaml2, /Authorization: "Bearer \$\{env:BRUD_MCP_TOKEN\}"/);
      assert.equal(yaml2.match(/- id: "mcp-dsh-app"/g)?.length, 1, 'Existing mcp-dsh-app entry should be updated in place');

      // 3. Global path resolution
      assert.equal(resolveClientConfigPath('dsh', 'linux', '/home/alice', dir, true), join('/home/alice', '.dsh', 'config.yaml'));
      assert.equal(resolveClientConfigPath('deepseek', 'win32', 'C:\\Users\\alice', dir, true), join('C:\\Users\\alice', '.dsh', 'config.yaml'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('connect cline writes .cline/mcp_settings.json, preserves existing servers, creates .bak backups, and resolves global paths', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-cline-'));
    const brudHome = join(dir, '.brud');
    mkdirSync(brudHome, { recursive: true });
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(join(dir, 'brud.mcp.json'), JSON.stringify({ name: 'cline-app' }));

    const clineCfgPath = join(dir, '.cline', 'mcp_settings.json');
    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      // 1. Default workspace write creates .cline/mcp_settings.json
      const code1 = await main(
        ['connect', 'cline', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code1, EXIT.ok, stderr);
      assert.equal(JSON.parse(stdout.trim()).configPath, clineCfgPath);

      const parsed1 = JSON.parse(readFileSync(clineCfgPath, 'utf8')) as {
        mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string>; disabled: boolean; autoApprove: unknown[] }>;
      };
      assert.equal(parsed1.mcpServers['cline-app']?.command, 'npx');
      assert.ok(parsed1.mcpServers['cline-app']?.args.includes('cline'));
      assert.deepEqual(parsed1.mcpServers['cline-app']?.env, {});
      assert.equal(parsed1.mcpServers['cline-app']?.disabled, false);
      assert.deepEqual(parsed1.mcpServers['cline-app']?.autoApprove, []);

      // 2. Existing config creates .bak backup, preserves existing servers, and supports streamableHttp
      writeFileSync(clineCfgPath, JSON.stringify({
        mcpServers: {
          existing: { command: 'echo', args: ['hi'], disabled: false, autoApprove: [] },
        },
      }, null, 2));

      stdout = '';
      const code2 = await main(
        ['connect', 'cline', '--url', 'http://127.0.0.1:4321/mcp', '--home', brudHome, '--json'],
        io as never,
      );
      assert.equal(code2, EXIT.ok, stderr);

      const backups = readdirSync(join(dir, '.cline')).filter((f) => f.startsWith('mcp_settings.json.') && f.endsWith('.bak'));
      assert.equal(backups.length, 1, `Expected 1 timestamped backup, got ${backups.join(', ')}`);

      const parsed2 = JSON.parse(readFileSync(clineCfgPath, 'utf8')) as {
        mcpServers: Record<string, { type?: string; url?: string; headers?: { Authorization: string }; disabled: boolean; autoApprove: unknown[] }>;
      };
      assert.ok(parsed2.mcpServers.existing, 'Existing mcpServers entry must be preserved');
      assert.equal(parsed2.mcpServers['cline-app']?.type, 'streamableHttp');
      assert.equal(parsed2.mcpServers['cline-app']?.url, 'http://127.0.0.1:4321/mcp');
      assert.equal(parsed2.mcpServers['cline-app']?.headers?.Authorization, 'Bearer ${env:BRUD_MCP_TOKEN}');
      assert.equal(parsed2.mcpServers['cline-app']?.disabled, false);
      assert.deepEqual(parsed2.mcpServers['cline-app']?.autoApprove, []);

      // 3. Global path resolution (CLINE_MCP_SETTINGS_PATH, default ~/.cline/..., and VS Code fallback)
      const prevClineEnv = process.env.CLINE_MCP_SETTINGS_PATH;
      delete process.env.CLINE_MCP_SETTINGS_PATH;
      try {
        assert.equal(
          resolveClientConfigPath('cline', 'linux', '/home/alice', dir, true),
          join('/home/alice', '.cline', 'data', 'settings', 'cline_mcp_settings.json'),
        );
        assert.equal(
          resolveClientConfigPath('cline', 'win32', 'C:\\Users\\alice', dir, true),
          join('C:\\Users\\alice', '.cline', 'data', 'settings', 'cline_mcp_settings.json'),
        );

        const vsCodeHome = join(dir, 'vscode-home');
        const vsCodeFile = join(vsCodeHome, 'Library', 'Application Support', 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json');
        mkdirSync(join(vsCodeHome, 'Library', 'Application Support', 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings'), { recursive: true });
        writeFileSync(vsCodeFile, '{}\n');
        assert.equal(resolveClientConfigPath('cline', 'darwin', vsCodeHome, dir, true), vsCodeFile);

        process.env.CLINE_MCP_SETTINGS_PATH = '/custom/cline_mcp_settings.json';
        assert.equal(resolveClientConfigPath('cline', 'linux', '/home/alice', dir, true), '/custom/cline_mcp_settings.json');
      } finally {
        if (prevClineEnv !== undefined) {
          process.env.CLINE_MCP_SETTINGS_PATH = prevClineEnv;
        } else {
          delete process.env.CLINE_MCP_SETTINGS_PATH;
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tolerates JSONC comments and trailing commas, throws CONNECT_CONFLICT without --force, and overwrites with --force + .bak backup', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-connect-jsonc-force-'));
    const brudHome = join(dir, '.brud');
    mkdirSync(brudHome, { recursive: true });
    writeFileSync(join(dir, 'brud.config.json'), '{}\n');
    writeFileSync(join(dir, 'brud.mcp.json'), JSON.stringify({ name: 'jsonc-app' }));

    const zedSettingsPath = join(dir, '.zed', 'settings.json');
    mkdirSync(join(dir, '.zed'), { recursive: true });
    writeFileSync(
      zedSettingsPath,
      [
        '// Zed editor settings (JSONC)',
        '{',
        '  /* Block comment before theme */',
        '  "theme": "One Dark",',
        '  "homepage": "https://example.com//keep-slashes",',
        '  "context_servers": {',
        '    "jsonc-app": {',
        '      "url": "http://127.0.0.1:4321/mcp",',
        '    },',
        '  },',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    let stdout = '';
    let stderr = '';
    const io = {
      cwd: dir,
      out: (s: string) => { stdout += s; },
      err: (s: string) => { stderr += s; },
      in: process.stdin,
      isTty: false,
    };

    try {
      // 1. Without --force, switching existing HTTP entry to stdio fails with CONNECT_CONFLICT
      const conflictCode = await main(
        ['connect', 'zed', '--home', brudHome],
        io as never,
      );
      assert.equal(conflictCode, EXIT.failure);
      assert.match(stderr, /already exists/);

      // 2. With --force, JSONC file is parsed cleanly, conflicting entry is overwritten, and .bak backup is created
      stderr = '';
      stdout = '';
      const forceCode = await main(
        ['connect', 'zed', '--home', brudHome, '--force', '--json'],
        io as never,
      );
      assert.equal(forceCode, EXIT.ok, stderr);

      const backups = readdirSync(join(dir, '.zed')).filter((f) => f.startsWith('settings.json.') && f.endsWith('.bak'));
      assert.equal(backups.length, 1, `Expected 1 timestamped backup, got ${backups.join(', ')}`);

      const parsed = JSON.parse(readFileSync(zedSettingsPath, 'utf8')) as {
        theme: string;
        homepage: string;
        context_servers: Record<string, { command?: string; args?: string[]; url?: string }>;
      };
      assert.equal(parsed.theme, 'One Dark');
      assert.equal(parsed.homepage, 'https://example.com//keep-slashes');
      assert.equal(parsed.context_servers['jsonc-app']?.command, 'npx');
      assert.equal(parsed.context_servers['jsonc-app']?.url, undefined);
      assert.ok(JSON.parse(stdout.trim()).backupPath);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
