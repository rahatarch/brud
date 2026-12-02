import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { flagOn, flagText, UsageError, type FlagSpec, type ParsedArgs } from '../../core/args.js';
import { CommandError } from '../../core/errors.js';
import type { Io } from '../../core/io.js';
import type { Style } from '../../core/report.js';

export const CONNECT_FLAGS: FlagSpec = {
  boolean: ['help', 'json'],
  value: ['home', 'name', 'config-file', 'url', 'token-file', 'config'],
};

export function resolveStdioCommand(
  cwd = process.cwd(),
  platform = process.platform,
  argv1 = process.argv[1],
): { readonly command: string; readonly prefixArgs: readonly string[] } {
  if (platform === 'win32') {
    const installedCliJs = join(cwd, 'node_modules', '@brud', 'cli', 'dist', 'cli.js');
    if (existsSync(installedCliJs)) {
      return { command: process.execPath, prefixArgs: [resolve(installedCliJs)] };
    }
    const localBin = join(cwd, 'node_modules', '.bin', 'brud');
    if (existsSync(localBin)) {
      try {
        const target = realpathSync(localBin);
        if (target.endsWith('.js')) {
          return { command: process.execPath, prefixArgs: [target] };
        }
      } catch {
        // Fall through
      }
    }
    if (argv1 && existsSync(argv1)) {
      const resolvedArgv = resolve(argv1);
      if (resolvedArgv.endsWith('.js')) {
        return { command: process.execPath, prefixArgs: [resolvedArgv] };
      }
      if (resolvedArgv.endsWith('brud.cmd') || resolvedArgv.endsWith('brud.exe')) {
        return { command: resolvedArgv, prefixArgs: [] };
      }
    }
    const localCmd = join(cwd, 'node_modules', '.bin', 'brud.cmd');
    if (existsSync(localCmd)) {
      return { command: resolve(localCmd), prefixArgs: [] };
    }
    return { command: 'npx', prefixArgs: ['@brud/cli'] };
  }

  const localBin = join(cwd, 'node_modules', '.bin', 'brud');
  if (existsSync(localBin)) {
    return { command: resolve(localBin), prefixArgs: [] };
  }
  if (argv1 && existsSync(argv1)) {
    const resolvedArgv = resolve(argv1);
    if (resolvedArgv.endsWith('cli.js') || resolvedArgv.endsWith('brud')) {
      return { command: resolvedArgv, prefixArgs: [] };
    }
  }
  return { command: 'npx', prefixArgs: ['@brud/cli'] };
}

type SupportedClient = 'claude' | 'claude-code' | 'cursor' | 'windsurf';

export function resolveClientConfigPath(
  client: SupportedClient,
  platform = process.platform,
  homeDir = homedir(),
  cwd = process.cwd(),
): string {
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

function buildHttpEntry(
  client: Exclude<SupportedClient, 'claude'>,
  url: string,
  bearerToken?: string,
): Record<string, unknown> {
  const authValue = bearerToken
    ? `Bearer ${bearerToken}`
    : client === 'claude-code'
      ? 'Bearer ${BRUD_MCP_TOKEN}'
      : 'Bearer ${env:BRUD_MCP_TOKEN}';

  if (client === 'claude-code') {
    return {
      type: 'http',
      url,
      headers: { Authorization: authValue },
    };
  }
  if (client === 'cursor') {
    return {
      url,
      headers: { Authorization: authValue },
    };
  }
  return {
    serverUrl: url,
    headers: { Authorization: authValue },
  };
}

function sanitizeServerKey(raw: string, _client: SupportedClient): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
}

function readFlagValueFromArgs(args: readonly unknown[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index >= 0 && typeof args[index + 1] === 'string') {
    return args[index + 1] as string;
  }
  return undefined;
}

function entryMatchesApp(entry: unknown, brudHome: string, httpUrl?: string): boolean {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return false;
  }
  const obj = entry as Record<string, unknown>;
  if (Array.isArray(obj.args)) {
    const existingHome = readFlagValueFromArgs(obj.args, '--home');
    if (existingHome) {
      return resolve(existingHome) === resolve(brudHome);
    }
    const existingArgUrl = readFlagValueFromArgs(obj.args, '--url');
    if (existingArgUrl && httpUrl) {
      return existingArgUrl === httpUrl;
    }
    return false;
  }
  const existingUrl = typeof obj.url === 'string'
    ? obj.url
    : typeof obj.serverUrl === 'string'
      ? obj.serverUrl
      : undefined;
  if (existingUrl && httpUrl) {
    return existingUrl === httpUrl;
  }
  return false;
}

export async function runConnect(io: Io, _style: Style, args: ParsedArgs): Promise<number> {
  const clientRaw = args.positionals[0]?.toLowerCase();
  if (clientRaw !== 'claude' && clientRaw !== 'claude-code' && clientRaw !== 'cursor' && clientRaw !== 'windsurf') {
    throw new UsageError(
      'Usage: brud connect <claude|claude-code|cursor|windsurf> [--home <dir>] [--url <http://127.0.0.1:port/mcp>] [--token-file <path>] [--name <serverName>]',
    );
  }

  const cwd = io.cwd ?? process.cwd();
  const client: SupportedClient = clientRaw;
  const httpUrl = flagText(args, 'url');
  const tokenFile = flagText(args, 'token-file');
  const brudHome = resolve(cwd, flagText(args, 'home') ?? io.env?.BRUD_DAEMON_HOME ?? process.env.BRUD_DAEMON_HOME ?? join(cwd, '.brud'));
  const targetPath = resolve(cwd, flagText(args, 'config-file') ?? resolveClientConfigPath(client, process.platform, homedir(), cwd));

  const explicitConfig = flagText(args, 'config');
  const defaultMcpConfig = join(cwd, 'brud.mcp.json');
  const homeParentConfig = join(dirname(brudHome), 'brud.mcp.json');
  const resolvedConfig = explicitConfig
    ? resolve(cwd, explicitConfig)
    : existsSync(defaultMcpConfig)
      ? resolve(defaultMcpConfig)
      : existsSync(homeParentConfig)
        ? resolve(homeParentConfig)
        : undefined;

  const explicitName = flagText(args, 'name');
  let serverName: string;
  if (explicitName !== undefined) {
    serverName = sanitizeServerKey(explicitName, client);
    if (!serverName) {
      throw new UsageError('--name must contain at least one letter, digit, "-" or "_".');
    }
  } else if (resolvedConfig) {
    const mcpModule = await import('@brud/mcp');
    const config = mcpModule.loadMcpConfig(resolvedConfig);
    serverName = sanitizeServerKey(config.name, client) || 'brud';
  } else {
    serverName = 'brud';
  }

  mkdirSync(dirname(targetPath), { recursive: true });

  let existing: Record<string, unknown> = {};
  const targetExists = existsSync(targetPath);
  if (targetExists) {
    const parsed: unknown = JSON.parse(readFileSync(targetPath, 'utf8'));
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      existing = parsed as Record<string, unknown>;
    }
  }

  const mcpServers = (
    typeof existing.mcpServers === 'object'
    && existing.mcpServers !== null
    && !Array.isArray(existing.mcpServers)
  )
    ? { ...(existing.mcpServers as Record<string, unknown>) }
    : {};

  if (serverName in mcpServers && !entryMatchesApp(mcpServers[serverName], brudHome, httpUrl)) {
    throw new CommandError(
      'CONNECT_CONFLICT',
      `MCP server "${serverName}" already exists in ${targetPath} and points to a different app. Re-run with --name <other> to avoid overwriting it.`,
    );
  }

  let backupPath: string | undefined;
  if (targetExists) {
    backupPath = createTimestampedBackup(targetPath);
  }

  if (serverName !== 'brud' && 'brud' in mcpServers && entryMatchesApp(mcpServers.brud, brudHome, httpUrl)) {
    delete mcpServers.brud;
  }

  const resolvedTokenFile = tokenFile ? resolve(cwd, tokenFile) : join(brudHome, 'mcp-http.token');
  let embeddedToken: string | undefined;
  if (httpUrl && existsSync(resolvedTokenFile)) {
    const raw = readFileSync(resolvedTokenFile, 'utf8').trim();
    if (raw.length > 0) {
      embeddedToken = raw;
    }
  }

  if (httpUrl && client === 'claude') {
    const stdioCmd = resolveStdioCommand(cwd);
    mcpServers[serverName] = {
      command: stdioCmd.command,
      args: [
        ...stdioCmd.prefixArgs,
        'mcp',
        '--url',
        httpUrl,
        '--home',
        brudHome,
      ],
    };
  } else if (httpUrl) {
    mcpServers[serverName] = buildHttpEntry(client as Exclude<SupportedClient, 'claude'>, httpUrl, embeddedToken);
  } else {
    const stdioCmd = resolveStdioCommand(cwd);
    mcpServers[serverName] = {
      command: stdioCmd.command,
      args: [
        ...stdioCmd.prefixArgs,
        'mcp',
        ...(resolvedConfig ? ['--config', resolvedConfig] : []),
        '--home',
        brudHome,
        '--client',
        client,
      ],
    };
  }

  const next = { ...existing, mcpServers };
  writeFileSync(targetPath, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', ...(embeddedToken ? { mode: 0o600 } : {}) });
  if (embeddedToken) {
    const mcpModule = await import('@brud/mcp');
    mcpModule.restrictOwnerFilePermissions(targetPath);
  }

  if (flagOn(args, 'json')) {
    io.out(
      `${JSON.stringify({
        ok: true,
        client,
        mode: httpUrl ? (client === 'claude' ? 'relay' : 'http') : 'stdio',
        serverName,
        configPath: targetPath,
        ...(httpUrl ? { url: httpUrl, tokenConfigured: Boolean(embeddedToken), tokenFile: resolvedTokenFile } : {}),
        ...(backupPath ? { backupPath } : {}),
      })}\n`,
    );
  } else {
    const modeLabel = httpUrl ? (client === 'claude' ? 'stdio-to-http relay' : 'http') : 'stdio';
    io.out(`Connected ${client} to BrudOS MCP (${serverName}, ${modeLabel}).\nConfig: ${targetPath}\n`);
    if (httpUrl && client === 'claude') {
      io.out('Quit and reopen Claude Desktop to load the updated MCP server.\n');
    } else if (httpUrl) {
      if (embeddedToken) {
        io.out(`Restart ${client} to connect.\n`);
      } else {
        io.out(`Start the app once to create ${resolvedTokenFile}, then re-run brud connect (or set BRUD_MCP_TOKEN).\n`);
      }
    }
    if (backupPath) {
      io.out(`Backup: ${backupPath}\n`);
    }
  }

  return 0;
}
