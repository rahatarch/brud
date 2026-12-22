import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import {
  SETUP_CLIENTS,
  agentPackageVersion,
  normalizeSetupClient,
  resolveAgentLaunch,
  resolveClientConfigPath,
  runSetup,
  type SetupClient,
  type SetupOptions,
} from './setup.js';

const VERSION = agentPackageVersion();
const NPX_ARGS = ['-y', `@brud/agent@${VERSION}`];

function npxEntry(): { command: string; args: string[] } {
  return { command: 'npx', args: [...NPX_ARGS] };
}

interface Sandbox {
  readonly root: string;
  readonly cwd: string;
  readonly homeDir: string;
  readonly localAgentPath: string;
  readonly options: (overrides?: Partial<SetupOptions>) => SetupOptions;
}

interface SandboxOptions {
  readonly local?: boolean;
  readonly nonTmp?: boolean;
  readonly ephemeral?: boolean;
  readonly platform?: NodeJS.Platform;
}

function sandbox(t: TestContext, sandboxOptions: SandboxOptions = {}): Sandbox {
  const parent = sandboxOptions.ephemeral !== true && (sandboxOptions.local === true || sandboxOptions.nonTmp === true)
    ? process.cwd()
    : tmpdir();
  const root = mkdtempSync(join(parent, '.agent-setup-test-'));
  const cwd = join(root, 'project');
  const homeDir = join(root, 'home');
  const localAgentPath = resolve(join(cwd, 'node_modules', '.bin', 'brud-agent'));

  mkdirSync(cwd, { recursive: true });
  mkdirSync(homeDir, { recursive: true });

  if (sandboxOptions.local === true) {
    mkdirSync(join(cwd, 'node_modules', '.bin'), { recursive: true });
    writeFileSync(localAgentPath, '#!/usr/bin/env node\n', 'utf8');
  }

  t.after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  return {
    root,
    cwd,
    homeDir,
    localAgentPath,
    options: (overrides = {}) => ({
      cwd,
      homeDir,
      platform: sandboxOptions.platform ?? 'linux',
      argv1: join(root, 'not-a-cli'),
      ...overrides,
    }),
  };
}

function capture(): { out: string[]; err: string[]; options: Pick<SetupOptions, 'out' | 'err'> } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    options: {
      out: (text) => { out.push(text); },
      err: (text) => { err.push(text); },
    },
  };
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

function assertPresetEntry(
  rawClient: string,
  client: SetupClient,
  configPath: string,
  launch: { readonly command: string; readonly args: readonly string[] },
): void {
  if (client === 'hermes') {
    const raw = readFileSync(configPath, 'utf8');
    assert.match(raw, /^mcp_servers:/mu);
    assert.match(raw, /^ {2}brud-agent:/mu);
    assert.ok(raw.includes(`command: ${JSON.stringify(launch.command)}`), `${rawClient}: command`);
    if (launch.args.length > 0) {
      assert.ok(raw.includes(`      - ${JSON.stringify(launch.args[0])}`), `${rawClient}: first arg`);
    }
  } else if (client === 'dsh') {
    const raw = readFileSync(configPath, 'utf8');
    assert.match(raw, /id: "mcp-brud-agent"/u);
    assert.match(raw, /serverName: "brud-agent"/u);
    assert.match(raw, /transport: stdio/u);
    assert.ok(raw.includes(`command: ${JSON.stringify(launch.command)}`), `${rawClient}: command`);
    if (launch.args.length > 0) {
      assert.ok(raw.includes(`      - ${JSON.stringify(launch.args[0])}`), `${rawClient}: first arg`);
    }
  } else {
    const config = readJson(configPath);
    const key = client === 'kilo' ? 'mcp' : client === 'zed' ? 'context_servers' : 'mcpServers';
    const servers = config[key] as Record<string, unknown>;
    const entry = servers['brud-agent'];

    if (client === 'kilo') {
      assert.deepEqual(entry, { type: 'local', command: [launch.command, ...launch.args], enabled: true });
    } else if (client === 'zed') {
      assert.deepEqual(entry, { command: launch.command, args: [...launch.args], env: {} });
    } else if (client === 'cline') {
      assert.deepEqual(entry, { command: launch.command, args: [...launch.args], env: {}, disabled: false, autoApprove: [] });
    } else {
      assert.deepEqual(entry, { command: launch.command, args: [...launch.args] });
    }
  }
}

function clearPathEnv(t: TestContext): void {
  const previousEnv = {
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    APPDATA: process.env.APPDATA,
    CLINE_MCP_SETTINGS_PATH: process.env.CLINE_MCP_SETTINGS_PATH,
  };
  delete process.env.XDG_CONFIG_HOME;
  delete process.env.APPDATA;
  delete process.env.CLINE_MCP_SETTINGS_PATH;
  t.after(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });
}

test('setup writes locally-resolved brud-agent entries for every client preset', async (t) => {
  clearPathEnv(t);

  for (const rawClient of SETUP_CLIENTS) {
    const box = sandbox(t, { local: true });
    const client = normalizeSetupClient(rawClient) as SetupClient;
    const io = capture();
    const code = await runSetup(['--client', rawClient], { ...box.options(), ...io.options });

    assert.equal(code, 0, `${rawClient}: ${io.err.join('')}`);

    const configPath = resolveClientConfigPath(client, 'linux', box.homeDir, box.cwd, false);
    assert.ok(existsSync(configPath), `${rawClient}: expected config at ${configPath}`);
    assertPresetEntry(rawClient, client, configPath, { command: box.localAgentPath, args: [] });

    const output = io.out.join('');
    assert.match(output, /Client:/u);
    assert.match(output, /Config:/u);
    assert.match(output, /Wrote brud-agent entry/u);
    assert.ok(output.includes(box.localAgentPath), `${rawClient}: summary names resolved command`);
    assert.match(output, /Ready — open your AI client and prompt it\./u);
  }
});

test('setup writes the npx launch fallback when the agent is not locally resolvable', async (t) => {
  clearPathEnv(t);

  for (const rawClient of SETUP_CLIENTS) {
    const box = sandbox(t);
    const client = normalizeSetupClient(rawClient) as SetupClient;
    const io = capture();
    const code = await runSetup(['--client', rawClient], { ...box.options(), ...io.options });

    assert.equal(code, 0, `${rawClient}: ${io.err.join('')}`);

    const configPath = resolveClientConfigPath(client, 'linux', box.homeDir, box.cwd, false);
    assert.ok(existsSync(configPath), `${rawClient}: expected config at ${configPath}`);
    assertPresetEntry(rawClient, client, configPath, { command: 'npx', args: NPX_ARGS });
    assert.ok(io.out.join('').includes(`command: npx -y @brud/agent@${VERSION}`), `${rawClient}: summary names npx command`);
  }
});

test('resolveAgentLaunch prefers the local binary and falls back to npx', async (t) => {
  const local = sandbox(t, { local: true });
  assert.deepEqual(resolveAgentLaunch(local.cwd, 'linux', join(local.root, 'none'), VERSION), {
    command: local.localAgentPath,
    args: [],
  });

  const ephemeral = sandbox(t, { local: true, ephemeral: true });
  assert.deepEqual(resolveAgentLaunch(ephemeral.cwd, 'linux', join(ephemeral.root, 'none'), VERSION), {
    command: 'npx',
    args: NPX_ARGS,
  });

  const plain = sandbox(t, { nonTmp: true });
  const cliJs = join(plain.root, 'dist', 'cli.js');
  mkdirSync(join(plain.root, 'dist'), { recursive: true });
  writeFileSync(cliJs, '#!/usr/bin/env node\n', 'utf8');
  assert.deepEqual(resolveAgentLaunch(plain.cwd, 'linux', cliJs, VERSION), {
    command: resolve(cliJs),
    args: [],
  });

  const win = sandbox(t, { nonTmp: true, platform: 'win32' });
  mkdirSync(join(win.cwd, 'node_modules', '@brud', 'agent', 'dist'), { recursive: true });
  const installedCli = join(win.cwd, 'node_modules', '@brud', 'agent', 'dist', 'cli.js');
  writeFileSync(installedCli, '#!/usr/bin/env node\n', 'utf8');
  assert.deepEqual(resolveAgentLaunch(win.cwd, 'win32', join(win.root, 'none'), VERSION), {
    command: process.execPath,
    args: [resolve(installedCli)],
  });
});

test('setup backs up an existing config and preserves its other entries', async (t) => {
  const box = sandbox(t);
  const configPath = join(box.cwd, '.mcp.json');
  const original = `${JSON.stringify({ mcpServers: { other: { command: 'echo' } } }, null, 2)}\n`;
  writeFileSync(configPath, original, 'utf8');
  const io = capture();

  const code = await runSetup(['--client', 'claude-code'], { ...box.options(), ...io.options });

  assert.equal(code, 0, io.err.join(''));
  const backups = readdirSync(box.cwd).filter((name) => name.startsWith('.mcp.json.') && name.endsWith('.bak'));
  assert.equal(backups.length, 1);
  assert.equal(readFileSync(join(box.cwd, backups[0]!), 'utf8'), original);

  const config = readJson(configPath) as { mcpServers: Record<string, unknown> };
  assert.deepEqual(config.mcpServers.other, { command: 'echo' });
  assert.deepEqual(config.mcpServers['brud-agent'], npxEntry());

  const output = io.out.join('');
  assert.match(output, /Backup:/u);
  assert.match(output, new RegExp(backups[0]!.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
});

test('setup is idempotent when brud-agent is already registered', async (t) => {
  const box = sandbox(t);
  const configPath = join(box.cwd, '.mcp.json');
  writeFileSync(configPath, JSON.stringify({ mcpServers: { other: { command: 'echo' } } }), 'utf8');

  const first = capture();
  assert.equal(await runSetup(['--client', 'claude-code'], { ...box.options(), ...first.options }), 0);
  const afterFirst = readFileSync(configPath, 'utf8');
  const backupsAfterFirst = readdirSync(box.cwd).filter((name) => name.endsWith('.bak')).length;

  const second = capture();
  assert.equal(await runSetup(['--client', 'claude-code'], { ...box.options(), ...second.options }), 0);

  assert.equal(readFileSync(configPath, 'utf8'), afterFirst);
  assert.equal(readdirSync(box.cwd).filter((name) => name.endsWith('.bak')).length, backupsAfterFirst);
  const output = second.out.join('');
  assert.match(output, /brud-agent is already registered/u);
  assert.match(output, /No changes written/u);
  assert.match(output, /Ready — open your AI client and prompt it\./u);
});

test('setup prompts interactively and accepts a client name or number', async (t) => {
  const byName = sandbox(t);
  const nameIo = capture();
  const questions: string[] = [];
  const nameCode = await runSetup([], {
    ...byName.options(),
    ...nameIo.options,
    prompt: async (question) => {
      questions.push(question);
      return 'cursor';
    },
  });

  assert.equal(nameCode, 0, nameIo.err.join(''));
  assert.equal(questions.length, 1);
  assert.ok(existsSync(join(byName.homeDir, '.cursor', 'mcp.json')));
  assert.match(nameIo.out.join(''), /1\. claude/u);
  assert.match(nameIo.out.join(''), /11\. cline/u);

  const byNumber = sandbox(t);
  const numberIo = capture();
  const numberCode = await runSetup([], {
    ...byNumber.options(),
    ...numberIo.options,
    prompt: async () => '2',
  });

  assert.equal(numberCode, 0, numberIo.err.join(''));
  assert.equal(numberIo.out.join('').includes('Client:  claude-code'), true);
  assert.ok(existsSync(join(byNumber.cwd, '.mcp.json')));
});

test('setup supports --config-file and does not prompt in non-interactive mode', async (t) => {
  const box = sandbox(t);
  const io = capture();
  const configFile = join(box.root, 'custom', 'mcp.json');

  const code = await runSetup(['--client', 'cursor', '--config-file', configFile], {
    ...box.options(),
    ...io.options,
    prompt: async () => { throw new Error('prompt should not be called'); },
  });

  assert.equal(code, 0, io.err.join(''));
  assert.ok(existsSync(configFile));
  assert.equal(existsSync(join(box.homeDir, '.cursor', 'mcp.json')), false);
  assert.deepEqual(readJson(configFile), { mcpServers: { 'brud-agent': npxEntry() } });
});

test('setup rejects unknown clients, unknown flags, and invalid existing configs', async (t) => {
  const box = sandbox(t);
  const io = capture();

  assert.equal(await runSetup(['--client', 'nope'], { ...box.options(), ...io.options }), 2);
  assert.match(io.err.join(''), /unknown client/u);

  const flagIo = capture();
  assert.equal(await runSetup(['--bogus'], { ...box.options(), ...flagIo.options }), 2);
  assert.match(flagIo.err.join(''), /unknown argument/u);

  const helpIo = capture();
  assert.equal(await runSetup(['--help'], { ...box.options(), ...helpIo.options }), 0);
  assert.match(helpIo.out.join(''), /Usage: brud-agent setup/u);

  const configFile = join(box.root, 'broken.json');
  writeFileSync(configFile, '{ not json', 'utf8');
  const brokenIo = capture();
  assert.equal(await runSetup(['--client', 'cursor', '--config-file', configFile], { ...box.options(), ...brokenIo.options }), 1);
  assert.match(brokenIo.err.join(''), /INVALID_CLIENT_CONFIG/u);
  assert.equal(readFileSync(configFile, 'utf8'), '{ not json');
});

test('setup parses JSONC client configs and preserves comments-adjacent entries', async (t) => {
  const box = sandbox(t);
  const configFile = join(box.root, 'cursor.json');
  writeFileSync(configFile, '{\n  // keep this entry\n  "mcpServers": { "other": { "command": "echo" }, },\n}\n', 'utf8');
  const io = capture();

  const code = await runSetup(['--client', 'cursor', '--config-file', configFile], { ...box.options(), ...io.options });

  assert.equal(code, 0, io.err.join(''));
  const config = readJson(configFile) as { mcpServers: Record<string, unknown> };
  assert.deepEqual(config.mcpServers.other, { command: 'echo' });
  assert.deepEqual(config.mcpServers['brud-agent'], npxEntry());
});
