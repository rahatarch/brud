import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { mergeDshMcpEntry, readDshMcpEntries, type DshMcpEntry } from './dshYaml.js';
import { mergeHermesMcpServer, readHermesMcpServers } from './hermesYaml.js';

/** The server entry name written into the client config. */
export const AGENT_SERVER_NAME = 'brud-agent';

/** The command the client runs to start the agent's stdio MCP server. */
export const AGENT_COMMAND = 'brud-agent';

/** The command and arguments a client entry launches. */
export interface AgentLaunch {
  readonly command: string;
  readonly args: readonly string[];
}

/** Reads the agent package version for the npx launch specifier. */
export function agentPackageVersion(): string {
  const raw = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
  const parsed = JSON.parse(raw) as { version?: unknown };

  if (typeof parsed.version !== 'string' || parsed.version.length === 0) {
    throw new Error('package.json has no version');
  }

  return parsed.version;
}

function isEphemeralPath(targetPath: string): boolean {
  const normalized = resolve(targetPath);
  const tmpRoot = resolve(tmpdir());

  return normalized.startsWith(tmpRoot) || normalized.includes(`${join('_npx')}`);
}

function npxLaunch(version: string): AgentLaunch {
  return { command: 'npx', args: ['-y', `@brud/agent@${version}`] };
}

/**
 * Resolves how an AI client should launch the agent's stdio server, copying
 * the CLI's stdio command fallback: a locally installed binary or entrypoint
 * when present, otherwise `npx -y @brud/agent@<version>` (including when
 * running from an npx/temp location).
 */
export function resolveAgentLaunch(
  cwd = process.cwd(),
  platform = process.platform,
  argv1 = process.argv[1],
  version = agentPackageVersion(),
): AgentLaunch {
  if (isEphemeralPath(cwd)) {
    return npxLaunch(version);
  }

  if (platform === 'win32') {
    const installedCliJs = join(cwd, 'node_modules', '@brud', 'agent', 'dist', 'cli.js');
    if (existsSync(installedCliJs) && !isEphemeralPath(installedCliJs)) {
      return { command: process.execPath, args: [resolve(installedCliJs)] };
    }

    const localBin = join(cwd, 'node_modules', '.bin', 'brud-agent');
    if (existsSync(localBin)) {
      try {
        const target = realpathSync(localBin);
        if (target.endsWith('.js') && !isEphemeralPath(target)) {
          return { command: process.execPath, args: [target] };
        }
      } catch {
        // Fall through
      }
    }

    if (argv1 && existsSync(argv1)) {
      const resolvedArgv = resolve(argv1);
      if (!isEphemeralPath(resolvedArgv)) {
        if (resolvedArgv.endsWith('.js')) {
          return { command: process.execPath, args: [resolvedArgv] };
        }
        if (resolvedArgv.endsWith('brud-agent.cmd') || resolvedArgv.endsWith('brud-agent.exe')) {
          return { command: resolvedArgv, args: [] };
        }
      }
    }

    const localCmd = join(cwd, 'node_modules', '.bin', 'brud-agent.cmd');
    if (existsSync(localCmd) && !isEphemeralPath(localCmd)) {
      return { command: resolve(localCmd), args: [] };
    }

    return npxLaunch(version);
  }

  const localBin = join(cwd, 'node_modules', '.bin', 'brud-agent');
  if (existsSync(localBin) && !isEphemeralPath(localBin)) {
    return { command: resolve(localBin), args: [] };
  }

  if (argv1 && existsSync(argv1)) {
    const resolvedArgv = resolve(argv1);
    if (!isEphemeralPath(resolvedArgv) && (resolvedArgv.endsWith('cli.js') || resolvedArgv.endsWith('brud-agent'))) {
      return { command: resolvedArgv, args: [] };
    }
  }

  return npxLaunch(version);
}

/** The client presets `brud-agent setup` offers, in list order. */
export const SETUP_CLIENTS = [
  'claude',
  'claude-code',
  'cursor',
  'windsurf',
  'antigravity',
  'kilo',
  'hermes',
  'zed',
  'dsh',
  'deepseek',
  'cline',
] as const;

/** One client preset name accepted by setup. */
export type SetupClientName = (typeof SETUP_CLIENTS)[number];

/** A normalized client preset (`deepseek` aliases `dsh`). */
export type SetupClient = Exclude<SetupClientName, 'deepseek'>;

/** What one setup run produced. */
export interface SetupResult {
  readonly ok: boolean;
  readonly client?: SetupClient;
  readonly configPath?: string;
  readonly serverName: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly alreadyRegistered: boolean;
  readonly written: boolean;
  readonly backupPath?: string;
  readonly error?: { readonly code: string; readonly message: string };
}

/** Options for tests and embedding. */
export interface SetupOptions {
  readonly out?: (text: string) => void;
  readonly err?: (text: string) => void;
  readonly prompt?: (question: string) => Promise<string>;
  readonly cwd?: string;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
  readonly argv1?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Normalizes a client name; `deepseek` maps to the `dsh` preset like the CLI. */
export function normalizeSetupClient(raw: string): SetupClient | undefined {
  const value = raw.trim().toLowerCase();
  if (!(SETUP_CLIENTS as readonly string[]).includes(value)) {
    return undefined;
  }
  return value === 'deepseek' ? 'dsh' : (value as SetupClient);
}

function resolveClineVsCodePath(platform: NodeJS.Platform, homeDir: string): string {
  const userBase = platform === 'darwin'
    ? join(homeDir, 'Library', 'Application Support', 'Code', 'User')
    : platform === 'win32'
      ? join(process.env.APPDATA ?? join(homeDir, 'AppData', 'Roaming'), 'Code', 'User')
      : join(process.env.XDG_CONFIG_HOME ?? join(homeDir, '.config'), 'Code', 'User');
  return join(userBase, 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json');
}

/** Resolves the client's config file path, copying the CLI connect preset rules. */
export function resolveClientConfigPath(
  client: SetupClient,
  platform = process.platform,
  homeDir = homedir(),
  cwd = process.cwd(),
  isGlobal = false,
): string {
  if (client === 'cline') {
    if (!isGlobal) {
      return join(cwd, '.cline', 'mcp_settings.json');
    }
    const envPath = process.env.CLINE_MCP_SETTINGS_PATH?.trim();
    if (envPath) {
      return envPath;
    }
    const cliPath = join(homeDir, '.cline', 'data', 'settings', 'cline_mcp_settings.json');
    if (existsSync(cliPath)) {
      return cliPath;
    }
    const vscodePath = resolveClineVsCodePath(platform, homeDir);
    if (existsSync(vscodePath)) {
      return vscodePath;
    }
    return cliPath;
  }
  if (client === 'dsh') {
    if (isGlobal) {
      const xdgPath = join(homeDir, '.config', 'dsh', 'harness.yaml');
      if (existsSync(xdgPath)) {
        return xdgPath;
      }
      return join(homeDir, '.dsh', 'config.yaml');
    }
    for (const candidate of ['harness.yaml', 'dsh.yaml', 'config.yaml']) {
      const p = join(cwd, candidate);
      if (existsSync(p)) {
        return p;
      }
    }
    return join(cwd, 'harness.yaml');
  }
  if (client === 'zed') {
    if (!isGlobal) {
      return join(cwd, '.zed', 'settings.json');
    }
    if (platform === 'darwin') {
      return join(homeDir, 'Library', 'Application Support', 'Zed', 'settings.json');
    }
    if (platform === 'win32') {
      return join(process.env.APPDATA ?? join(homeDir, 'AppData', 'Roaming'), 'Zed', 'settings.json');
    }
    return join(process.env.XDG_CONFIG_HOME ?? join(homeDir, '.config'), 'zed', 'settings.json');
  }
  if (client === 'hermes') {
    if (isGlobal) {
      const agentPath = join(homeDir, '.hermes', 'hermes-agent', 'config.yaml');
      if (existsSync(agentPath)) {
        return agentPath;
      }
      return join(homeDir, '.hermes', 'config.yaml');
    }
    if (existsSync(join(cwd, 'config.yaml'))) {
      return join(cwd, 'config.yaml');
    }
    if (existsSync(join(cwd, '.hermes'))) {
      return join(cwd, '.hermes', 'config.yaml');
    }
    return join(cwd, 'config.yaml');
  }
  if (client === 'kilo') {
    if (isGlobal) {
      if (platform === 'win32') {
        return join(process.env.APPDATA ?? join(homeDir, '.config'), 'kilo', 'kilo.json');
      }
      return join(process.env.XDG_CONFIG_HOME ?? join(homeDir, '.config'), 'kilo', 'kilo.json');
    }
    if (existsSync(join(cwd, 'kilo.json'))) {
      return join(cwd, 'kilo.json');
    }
    if (existsSync(join(cwd, 'kilo.jsonc'))) {
      return join(cwd, 'kilo.jsonc');
    }
    return join(cwd, '.kilo', 'kilo.json');
  }
  if (client === 'antigravity') {
    return isGlobal
      ? join(homeDir, '.gemini', 'config', 'mcp_config.json')
      : join(cwd, '.agents', 'mcp_config.json');
  }
  if (client === 'claude-code') {
    return join(cwd, '.mcp.json');
  }
  if (client === 'claude') {
    if (platform === 'darwin') {
      return join(homeDir, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
    }
    if (platform === 'win32') {
      return join(process.env.APPDATA ?? join(homeDir, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
    }
    return join(process.env.XDG_CONFIG_HOME ?? join(homeDir, '.config'), 'Claude', 'claude_desktop_config.json');
  }
  if (client === 'cursor') {
    return join(homeDir, '.cursor', 'mcp.json');
  }
  return join(homeDir, '.codeium', 'windsurf', 'mcp_config.json');
}

/** Parses JSON with comments and trailing commas, matching the CLI's client-config reader. */
export function parseClientJsonc(raw: string): unknown {
  let noComments = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    const next = raw[i + 1];

    if (inString) {
      noComments += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      noComments += ch;
    } else if (ch === '/' && next === '/') {
      i += 2;
      while (i < raw.length && raw[i] !== '\n') {
        i++;
      }
      if (i < raw.length && raw[i] === '\n') {
        noComments += '\n';
      }
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) {
        i++;
      }
      i++;
    } else {
      noComments += ch;
    }
  }

  let out = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i]!;
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === ',') {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j]!)) {
        j++;
      }
      if (noComments[j] === '}' || noComments[j] === ']') {
        continue;
      }
      out += ch;
    } else {
      out += ch;
    }
  }

  return JSON.parse(out);
}

function createTimestampedBackup(targetPath: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let candidate = `${targetPath}.${stamp}.bak`;
  let suffix = 1;
  while (existsSync(candidate)) {
    candidate = `${targetPath}.${stamp}-${suffix}.bak`;
    suffix++;
  }
  copyFileSync(targetPath, candidate);
  return candidate;
}

function jsonServersKey(client: SetupClient): 'mcpServers' | 'mcp' | 'context_servers' {
  if (client === 'kilo') {
    return 'mcp';
  }
  if (client === 'zed') {
    return 'context_servers';
  }
  return 'mcpServers';
}

function sameStrings(left: readonly string[] | undefined, right: readonly string[]): boolean {
  const values = left ?? [];
  return values.length === right.length && values.every((value, index) => value === right[index]);
}

function agentJsonEntry(client: SetupClient, launch: AgentLaunch): Record<string, unknown> {
  if (client === 'kilo') {
    return { type: 'local', command: [launch.command, ...launch.args], enabled: true };
  }
  const base: Record<string, unknown> = { command: launch.command, args: [...launch.args] };
  if (client === 'zed') {
    return { ...base, env: {} };
  }
  if (client === 'cline') {
    return { ...base, env: {}, disabled: false, autoApprove: [] };
  }
  return base;
}

function isAgentJsonEntry(client: SetupClient, entry: unknown, launch: AgentLaunch): boolean {
  if (!isRecord(entry)) {
    return false;
  }
  if (client === 'kilo') {
    if (entry.type !== 'local' || !Array.isArray(entry.command) || entry.command.some((item) => typeof item !== 'string')) {
      return false;
    }
    return sameStrings(entry.command as string[], [launch.command, ...launch.args]);
  }
  const args = Array.isArray(entry.args) && entry.args.every((item) => typeof item === 'string')
    ? (entry.args as string[])
    : undefined;
  return entry.command === launch.command && sameStrings(args, launch.args);
}

interface ConfigureContext {
  readonly cwd: string;
  readonly homeDir: string;
  readonly platform: NodeJS.Platform;
  readonly configFile: string | undefined;
  readonly global: boolean;
  readonly argv1: string | undefined;
}

function successResult(
  client: SetupClient,
  configPath: string,
  launch: AgentLaunch,
  state: { readonly alreadyRegistered: boolean; readonly backupPath?: string },
): SetupResult {
  return {
    ok: true,
    client,
    configPath,
    serverName: AGENT_SERVER_NAME,
    command: launch.command,
    args: launch.args,
    alreadyRegistered: state.alreadyRegistered,
    written: !state.alreadyRegistered,
    ...(state.backupPath === undefined ? {} : { backupPath: state.backupPath }),
  };
}

function configureJsonClient(client: SetupClient, configPath: string, launch: AgentLaunch): SetupResult {
  let existing: Record<string, unknown> = {};
  let raw: string | undefined;

  if (existsSync(configPath)) {
    raw = readFileSync(configPath, 'utf8');
    try {
      const parsed = parseClientJsonc(raw);
      if (isRecord(parsed)) {
        existing = parsed;
      }
    } catch (error: unknown) {
      return {
        ok: false,
        client,
        configPath,
        serverName: AGENT_SERVER_NAME,
        command: launch.command,
        args: launch.args,
        alreadyRegistered: false,
        written: false,
        error: { code: 'INVALID_CLIENT_CONFIG', message: `client config at ${configPath} is not valid JSON: ${error instanceof Error ? error.message : String(error)}` },
      };
    }
  }

  const serversKey = jsonServersKey(client);
  const servers = isRecord(existing[serversKey])
    ? { ...(existing[serversKey] as Record<string, unknown>) }
    : {};

  if (isAgentJsonEntry(client, servers[AGENT_SERVER_NAME], launch)) {
    return successResult(client, configPath, launch, { alreadyRegistered: true });
  }

  const backupPath = raw === undefined ? undefined : createTimestampedBackup(configPath);
  servers[AGENT_SERVER_NAME] = agentJsonEntry(client, launch);
  const next = { ...existing, [serversKey]: servers };

  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(configPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');

  return successResult(client, configPath, launch, {
    alreadyRegistered: false,
    ...(backupPath === undefined ? {} : { backupPath }),
  });
}

function configureHermesClient(configPath: string, launch: AgentLaunch): SetupResult {
  const raw = existsSync(configPath) ? readFileSync(configPath, 'utf8') : undefined;
  const existing = readHermesMcpServers(raw ?? '');
  const current = existing[AGENT_SERVER_NAME];

  if (current?.command === launch.command && sameStrings(current.args, launch.args)) {
    return successResult('hermes', configPath, launch, { alreadyRegistered: true });
  }

  const backupPath = raw === undefined ? undefined : createTimestampedBackup(configPath);
  const updated = mergeHermesMcpServer(raw ?? '', AGENT_SERVER_NAME, { command: launch.command, args: launch.args });

  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(configPath, updated, 'utf8');

  return successResult('hermes', configPath, launch, {
    alreadyRegistered: false,
    ...(backupPath === undefined ? {} : { backupPath }),
  });
}

function configureDshClient(configPath: string, launch: AgentLaunch): SetupResult {
  const raw = existsSync(configPath) ? readFileSync(configPath, 'utf8') : undefined;
  const existing = readDshMcpEntries(raw ?? '');
  const targetId = `mcp-${AGENT_SERVER_NAME}`;
  const current = existing.get(targetId);

  if (current?.command === launch.command && sameStrings(current.args, launch.args)) {
    return successResult('dsh', configPath, launch, { alreadyRegistered: true });
  }

  const backupPath = raw === undefined ? undefined : createTimestampedBackup(configPath);
  const entry: DshMcpEntry = {
    serverName: AGENT_SERVER_NAME,
    transport: 'stdio',
    command: launch.command,
    args: launch.args,
    env: {},
  };
  const updated = mergeDshMcpEntry(raw ?? '', entry);

  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(configPath, updated, 'utf8');

  return successResult('dsh', configPath, launch, {
    alreadyRegistered: false,
    ...(backupPath === undefined ? {} : { backupPath }),
  });
}

function configureClient(client: SetupClient, context: ConfigureContext): SetupResult {
  const configPath = context.configFile === undefined
    ? resolve(resolveClientConfigPath(client, context.platform, context.homeDir, context.cwd, context.global))
    : resolve(context.cwd, context.configFile);
  const launch = resolveAgentLaunch(context.cwd, context.platform, context.argv1);

  if (client === 'hermes') {
    return configureHermesClient(configPath, launch);
  }
  if (client === 'dsh') {
    return configureDshClient(configPath, launch);
  }
  return configureJsonClient(client, configPath, launch);
}

/** Formats the confirmation summary printed by setup. */
export function formatSetupSummary(result: SetupResult): string {
  if (!result.ok) {
    const code = result.error?.code;
    return `Brud Agent setup failed${code === undefined ? '' : ` (${code})`}: ${result.error?.message ?? 'unknown error'}\n`;
  }

  const lines = [
    'Brud Agent setup',
    '',
    `  Client:  ${result.client ?? ''}`,
    `  Config:  ${result.configPath ?? ''}`,
    `  Server:  ${result.serverName} (command: ${[result.command, ...result.args].join(' ')})`,
  ];

  if (result.backupPath !== undefined) {
    lines.push(`  Backup:  ${result.backupPath}`);
  }

  lines.push('');

  if (result.alreadyRegistered) {
    lines.push(`${result.serverName} is already registered in ${result.configPath ?? ''}. No changes written.`);
  } else {
    lines.push(`Wrote ${result.serverName} entry to ${result.configPath ?? ''}.`);
  }

  lines.push('', 'Ready — open your AI client and prompt it.');

  return `${lines.join('\n')}\n`;
}

const SETUP_USAGE = `Usage: brud-agent setup [--client <name>] [--config-file <path>] [--global]

Configure an AI client to run the Brud Agent stdio server.

Clients: ${SETUP_CLIENTS.join(', ')}

Without --client, setup asks which client to configure.
--config-file writes that exact file instead of the client's default path.
`;

interface ParsedSetupArgs {
  readonly help: boolean;
  readonly client?: string;
  readonly configFile?: string;
  readonly global: boolean;
}

function parseSetupArgs(argv: readonly string[]): { readonly ok: true; readonly args: ParsedSetupArgs } | { readonly ok: false; readonly message: string } {
  let help = false;
  let client: string | undefined;
  let configFile: string | undefined;
  let global = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;

    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--global') {
      global = true;
      continue;
    }
    if (arg === '--client' || arg === '--config-file') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) {
        return { ok: false, message: `${arg} needs a value` };
      }
      index += 1;
      if (arg === '--client') {
        client = value;
      } else {
        configFile = value;
      }
      continue;
    }
    if (arg.startsWith('--client=')) {
      client = arg.slice('--client='.length);
      continue;
    }
    if (arg.startsWith('--config-file=')) {
      configFile = arg.slice('--config-file='.length);
      continue;
    }

    return { ok: false, message: `unknown argument "${arg}"` };
  }

  return {
    ok: true,
    args: {
      help,
      global,
      ...(client === undefined ? {} : { client }),
      ...(configFile === undefined ? {} : { configFile }),
    },
  };
}

async function chooseClient(
  prompt: (question: string) => Promise<string>,
  out: (text: string) => void,
  err: (text: string) => void,
): Promise<SetupClient | undefined> {
  out('Which AI client do you want to use with Brud Agent?\n');
  SETUP_CLIENTS.forEach((name, index) => {
    out(`  ${index + 1}. ${name}\n`);
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const answer = (await prompt('Select a client (name or number): ')).trim();
    const numeric = /^\d+$/u.test(answer) ? Number(answer) : NaN;
    const candidate = Number.isInteger(numeric) && numeric >= 1 && numeric <= SETUP_CLIENTS.length
      ? SETUP_CLIENTS[numeric - 1]
      : answer;
    const client = candidate === undefined ? undefined : normalizeSetupClient(candidate);

    if (client !== undefined) {
      return client;
    }

    err(`Unknown client "${answer}". Choose one of: ${SETUP_CLIENTS.join(', ')}\n`);
  }

  return undefined;
}

/**
 * `brud-agent setup [--client <name>] [--config-file <path>] [--global]`:
 * asks which AI client to configure, backs up any existing config, writes a
 * `brud-agent` stdio entry, and prints a summary. Idempotent when the entry is
 * already registered.
 */
export async function runSetup(argv: readonly string[], options: SetupOptions = {}): Promise<number> {
  const out = options.out ?? ((text: string) => { process.stdout.write(text); });
  const err = options.err ?? ((text: string) => { process.stderr.write(text); });
  const parsed = parseSetupArgs(argv);

  if (!parsed.ok) {
    err(`brud-agent setup: ${parsed.message}\n${SETUP_USAGE}`);
    return 2;
  }

  if (parsed.args.help) {
    out(SETUP_USAGE);
    return 0;
  }

  const cwd = options.cwd ?? process.cwd();
  const homeDir = options.homeDir ?? homedir();
  const platform = options.platform ?? process.platform;
  const argv1 = options.argv1 ?? process.argv[1];

  let closePrompt: (() => void) | undefined;
  let prompt = options.prompt;

  if (prompt === undefined) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    prompt = (question: string) => rl.question(question);
    closePrompt = () => rl.close();
  }

  try {
    let client: SetupClient | undefined;

    if (parsed.args.client !== undefined) {
      client = normalizeSetupClient(parsed.args.client);
      if (client === undefined) {
        err(`brud-agent setup: unknown client "${parsed.args.client}". Choose one of: ${SETUP_CLIENTS.join(', ')}\n`);
        return 2;
      }
    } else {
      client = await chooseClient(prompt, out, err);
      if (client === undefined) {
        return 2;
      }
    }

    const result = configureClient(client, {
      cwd,
      homeDir,
      platform,
      configFile: parsed.args.configFile,
      global: parsed.args.global,
      argv1,
    });

    if (result.ok) {
      out(formatSetupSummary(result));
      return 0;
    }

    err(formatSetupSummary(result));
    return 1;
  } catch (error: unknown) {
    err(`brud-agent setup: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  } finally {
    closePrompt?.();
  }
}
