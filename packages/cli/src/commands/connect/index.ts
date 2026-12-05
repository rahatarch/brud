import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { flagOn, flagText, UsageError, type FlagSpec, type ParsedArgs } from '../../core/args.js';
import { CommandError } from '../../core/errors.js';
import type { Io } from '../../core/io.js';
import { readOwnPackage } from '../../core/project.js';
import type { Style } from '../../core/report.js';
import { mergeHermesMcpServer, readHermesMcpServers, type HermesServerEntry } from './hermesYaml.js';
import { mergeDshMcpEntry, readDshMcpEntries, type DshMcpEntry } from './dshYaml.js';

export const CONNECT_FLAGS: FlagSpec = {
  boolean: ['help', 'json', 'global', 'force'],
  value: ['home', 'name', 'config-file', 'url', 'token-file', 'config'],
};

/**
 * Strips `//` line comments, `/* ... *\/` block comments, and trailing commas
 * outside JSON string literals before calling `JSON.parse`.
 */
export function parseJsonc(raw: string): unknown {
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

function isEphemeralPath(targetPath: string): boolean {
  const normalized = resolve(targetPath);
  const tmpRoot = resolve(tmpdir());
  return normalized.startsWith(tmpRoot) || normalized.includes(`${join('_npx')}`);
}

function npxFallbackCommand(): { readonly command: string; readonly prefixArgs: readonly string[] } {
  return { command: 'npx', prefixArgs: ['-y', `@brud/cli@${readOwnPackage().version}`] };
}

export function resolveStdioCommand(
  cwd = process.cwd(),
  platform = process.platform,
  argv1 = process.argv[1],
): { readonly command: string; readonly prefixArgs: readonly string[] } {
  if (isEphemeralPath(cwd)) {
    return npxFallbackCommand();
  }

  if (platform === 'win32') {
    const installedCliJs = join(cwd, 'node_modules', '@brud', 'cli', 'dist', 'cli.js');
    if (existsSync(installedCliJs) && !isEphemeralPath(installedCliJs)) {
      return { command: process.execPath, prefixArgs: [resolve(installedCliJs)] };
    }
    const localBin = join(cwd, 'node_modules', '.bin', 'brud');
    if (existsSync(localBin)) {
      try {
        const target = realpathSync(localBin);
        if (target.endsWith('.js') && !isEphemeralPath(target)) {
          return { command: process.execPath, prefixArgs: [target] };
        }
      } catch {
        // Fall through
      }
    }
    if (argv1 && existsSync(argv1)) {
      const resolvedArgv = resolve(argv1);
      if (!isEphemeralPath(resolvedArgv)) {
        if (resolvedArgv.endsWith('.js')) {
          return { command: process.execPath, prefixArgs: [resolvedArgv] };
        }
        if (resolvedArgv.endsWith('brud.cmd') || resolvedArgv.endsWith('brud.exe')) {
          return { command: resolvedArgv, prefixArgs: [] };
        }
      }
    }
    const localCmd = join(cwd, 'node_modules', '.bin', 'brud.cmd');
    if (existsSync(localCmd) && !isEphemeralPath(localCmd)) {
      return { command: resolve(localCmd), prefixArgs: [] };
    }
    return npxFallbackCommand();
  }

  const localBin = join(cwd, 'node_modules', '.bin', 'brud');
  if (existsSync(localBin) && !isEphemeralPath(localBin)) {
    return { command: resolve(localBin), prefixArgs: [] };
  }
  if (argv1 && existsSync(argv1)) {
    const resolvedArgv = resolve(argv1);
    if (!isEphemeralPath(resolvedArgv) && (resolvedArgv.endsWith('cli.js') || resolvedArgv.endsWith('brud'))) {
      return { command: resolvedArgv, prefixArgs: [] };
    }
  }
  return npxFallbackCommand();
}

type SupportedClient = 'claude' | 'claude-code' | 'cursor' | 'windsurf' | 'antigravity' | 'kilo' | 'hermes' | 'zed' | 'dsh' | 'deepseek' | 'cline';

function resolveClineVsCodePath(platform: NodeJS.Platform, homeDir: string): string {
  const userBase = platform === 'darwin'
    ? join(homeDir, 'Library', 'Application Support', 'Code', 'User')
    : platform === 'win32'
      ? join(process.env.APPDATA ?? join(homeDir, 'AppData', 'Roaming'), 'Code', 'User')
      : join(process.env.XDG_CONFIG_HOME ?? join(homeDir, '.config'), 'Code', 'User');
  return join(userBase, 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json');
}

export function resolveClientConfigPath(
  client: SupportedClient,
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
  if (client === 'dsh' || client === 'deepseek') {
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
): Record<string, unknown> {
  const authValue = client === 'claude-code'
    ? 'Bearer ${BRUD_MCP_TOKEN}'
    : 'Bearer ${env:BRUD_MCP_TOKEN}';

  if (client === 'claude-code') {
    return {
      type: 'http',
      url,
      headers: { Authorization: authValue },
    };
  }
  if (client === 'cursor' || client === 'hermes' || client === 'zed') {
    return {
      url,
      headers: { Authorization: authValue },
    };
  }
  if (client === 'cline') {
    return {
      type: 'streamableHttp',
      url,
      headers: { Authorization: authValue },
      disabled: false,
      autoApprove: [],
    };
  }
  if (client === 'kilo') {
    return {
      type: 'remote',
      url,
      headers: { Authorization: authValue },
      enabled: true,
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
  const argList = Array.isArray(obj.args)
    ? obj.args
    : Array.isArray(obj.command)
      ? obj.command
      : undefined;
  if (argList) {
    const existingHome = readFlagValueFromArgs(argList, '--home');
    if (existingHome) {
      return resolve(existingHome) === resolve(brudHome);
    }
    const existingArgUrl = readFlagValueFromArgs(argList, '--url');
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
  if (
    clientRaw !== 'claude'
    && clientRaw !== 'claude-code'
    && clientRaw !== 'cursor'
    && clientRaw !== 'windsurf'
    && clientRaw !== 'antigravity'
    && clientRaw !== 'kilo'
    && clientRaw !== 'hermes'
    && clientRaw !== 'zed'
    && clientRaw !== 'dsh'
    && clientRaw !== 'deepseek'
    && clientRaw !== 'cline'
  ) {
    throw new UsageError(
      'Usage: brud connect <claude|claude-code|cursor|windsurf|antigravity|kilo|hermes|zed|dsh|cline> [--global] [--force] [--home <dir>] [--url <http://127.0.0.1:port/mcp>] [--token-file <path>] [--name <serverName>]',
    );
  }

  const cwd = io.cwd ?? process.cwd();
  const client: SupportedClient = clientRaw === 'deepseek' ? 'dsh' : clientRaw;
  const force = flagOn(args, 'force');
  const httpUrl = flagText(args, 'url');
  const tokenFile = flagText(args, 'token-file');
  const explicitHome = flagText(args, 'home');
  const explicitConfig = flagText(args, 'config');

  const hasCwdApp = existsSync(join(cwd, 'brud.config.json')) || existsSync(join(cwd, 'brud.mcp.json'));
  const hasExplicitConfig = explicitConfig !== undefined && existsSync(resolve(cwd, explicitConfig));
  const hasExplicitHome = explicitHome !== undefined && existsSync(resolve(cwd, explicitHome));
  if (!hasCwdApp && !hasExplicitConfig && !hasExplicitHome) {
    io.err('No BrudOS app found in this folder. Run `npx -y @brud/cli init` to create one, then run connect again.\n');
    return 1;
  }

  const brudHome = resolve(cwd, explicitHome ?? io.env?.BRUD_DAEMON_HOME ?? process.env.BRUD_DAEMON_HOME ?? join(cwd, '.brud'));
  const targetPath = resolve(
    cwd,
    flagText(args, 'config-file') ?? resolveClientConfigPath(client, process.platform, homedir(), cwd, flagOn(args, 'global')),
  );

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

  const resolvedTokenFile = tokenFile ? resolve(cwd, tokenFile) : join(brudHome, 'mcp-http.token');

  if (client === 'dsh') {
    const rawYaml = existsSync(targetPath) ? readFileSync(targetPath, 'utf8') : '';
    const existingEntries = readDshMcpEntries(rawYaml);
    const targetId = `mcp-${serverName}`;
    const existingTarget = existingEntries.get(targetId);
    if (!force && existingTarget && !entryMatchesApp(existingTarget, brudHome, httpUrl)) {
      throw new CommandError(
        'CONNECT_CONFLICT',
        `MCP server "${targetId}" already exists in ${targetPath} and points to a different app. Re-run with --name <other> to avoid overwriting it.`,
      );
    }

    let dshBackup: string | undefined;
    if (existsSync(targetPath)) {
      dshBackup = createTimestampedBackup(targetPath);
    }

    const oldBrudEntry = existingEntries.get('mcp-brud');
    const removeOldBrud = serverName !== 'brud' && oldBrudEntry && entryMatchesApp(oldBrudEntry, brudHome, httpUrl)
      ? 'mcp-brud'
      : undefined;

    const dshEntry: DshMcpEntry = httpUrl
      ? {
          serverName,
          transport: 'streamable-http',
          url: httpUrl,
          headers: { Authorization: 'Bearer ${env:BRUD_MCP_TOKEN}' },
        }
      : (() => {
          const stdioCmd = resolveStdioCommand(cwd);
          return {
            serverName,
            transport: 'stdio',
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
            env: {},
          };
        })();

    const updatedYaml = mergeDshMcpEntry(rawYaml, dshEntry, removeOldBrud);
    writeFileSync(targetPath, updatedYaml, 'utf8');

    if (flagOn(args, 'json')) {
      io.out(
        `${JSON.stringify({
          ok: true,
          client,
          mode: httpUrl ? 'http' : 'stdio',
          serverName,
          configPath: targetPath,
          ...(httpUrl ? { url: httpUrl, envVar: 'BRUD_MCP_TOKEN', tokenFile: resolvedTokenFile } : {}),
          ...(dshBackup ? { backupPath: dshBackup } : {}),
        })}\n`,
      );
    } else {
      const modeLabel = httpUrl ? 'http' : 'stdio';
      io.out(`Connected ${client} to BrudOS MCP (${serverName}, ${modeLabel}).\nConfig: ${targetPath}\n`);
      if (httpUrl) {
        io.out(`Set BRUD_MCP_TOKEN from ${resolvedTokenFile} in your shell or ${client} environment, then restart ${client}.\n`);
      }
      if (dshBackup) {
        io.out(`Backup: ${dshBackup}\n`);
      }
    }
    return 0;
  }

  if (client === 'hermes') {
    const rawYaml = existsSync(targetPath) ? readFileSync(targetPath, 'utf8') : '';
    const existingServers = readHermesMcpServers(rawYaml);
    if (!force && serverName in existingServers && !entryMatchesApp(existingServers[serverName], brudHome, httpUrl)) {
      throw new CommandError(
        'CONNECT_CONFLICT',
        `MCP server "${serverName}" already exists in ${targetPath} and points to a different app. Re-run with --name <other> to avoid overwriting it.`,
      );
    }

    let hermesBackup: string | undefined;
    if (existsSync(targetPath)) {
      hermesBackup = createTimestampedBackup(targetPath);
    }

    const removeOldBrud = serverName !== 'brud' && 'brud' in existingServers && entryMatchesApp(existingServers.brud, brudHome, httpUrl)
      ? 'brud'
      : undefined;

    const hermesEntry: HermesServerEntry = httpUrl
      ? { url: httpUrl, headers: { Authorization: 'Bearer ${env:BRUD_MCP_TOKEN}' } }
      : (() => {
          const stdioCmd = resolveStdioCommand(cwd);
          return {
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
        })();

    const updatedYaml = mergeHermesMcpServer(rawYaml, serverName, hermesEntry, removeOldBrud);
    writeFileSync(targetPath, updatedYaml, 'utf8');

    if (flagOn(args, 'json')) {
      io.out(
        `${JSON.stringify({
          ok: true,
          client,
          mode: httpUrl ? 'http' : 'stdio',
          serverName,
          configPath: targetPath,
          ...(httpUrl ? { url: httpUrl, envVar: 'BRUD_MCP_TOKEN', tokenFile: resolvedTokenFile } : {}),
          ...(hermesBackup ? { backupPath: hermesBackup } : {}),
        })}\n`,
      );
    } else {
      const modeLabel = httpUrl ? 'http' : 'stdio';
      io.out(`Connected ${client} to BrudOS MCP (${serverName}, ${modeLabel}).\nConfig: ${targetPath}\n`);
      if (httpUrl) {
        io.out(`Set BRUD_MCP_TOKEN from ${resolvedTokenFile} in your shell or ${client} environment, then restart ${client}.\n`);
      }
      if (hermesBackup) {
        io.out(`Backup: ${hermesBackup}\n`);
      }
    }
    return 0;
  }

  let existing: Record<string, unknown> = {};
  const targetExists = existsSync(targetPath);
  if (targetExists) {
    const parsed: unknown = parseJsonc(readFileSync(targetPath, 'utf8'));
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      existing = parsed as Record<string, unknown>;
    }
  }

  const serversKey = client === 'kilo'
    ? 'mcp'
    : client === 'zed'
      ? 'context_servers'
      : 'mcpServers';
  const mcpServers = (
    typeof existing[serversKey] === 'object'
    && existing[serversKey] !== null
    && !Array.isArray(existing[serversKey])
  )
    ? { ...(existing[serversKey] as Record<string, unknown>) }
    : {};

  if (!force && serverName in mcpServers && !entryMatchesApp(mcpServers[serverName], brudHome, httpUrl)) {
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
    mcpServers[serverName] = buildHttpEntry(client as Exclude<SupportedClient, 'claude'>, httpUrl);
  } else if (client === 'kilo') {
    const stdioCmd = resolveStdioCommand(cwd);
    mcpServers[serverName] = {
      type: 'local',
      command: [
        stdioCmd.command,
        ...stdioCmd.prefixArgs,
        'mcp',
        ...(resolvedConfig ? ['--config', resolvedConfig] : []),
        '--home',
        brudHome,
        '--client',
        client,
      ],
      enabled: true,
    };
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
      ...(client === 'zed' ? { env: {} } : {}),
      ...(client === 'cline' ? { env: {}, disabled: false, autoApprove: [] } : {}),
    };
  }

  const next = { ...existing, [serversKey]: mcpServers };
  writeFileSync(targetPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');

  if (flagOn(args, 'json')) {
    io.out(
      `${JSON.stringify({
        ok: true,
        client,
        mode: httpUrl ? (client === 'claude' ? 'relay' : 'http') : 'stdio',
        serverName,
        configPath: targetPath,
        ...(httpUrl ? { url: httpUrl, envVar: 'BRUD_MCP_TOKEN', tokenFile: resolvedTokenFile } : {}),
        ...(backupPath ? { backupPath } : {}),
      })}\n`,
    );
  } else {
    const modeLabel = httpUrl ? (client === 'claude' ? 'stdio-to-http relay' : 'http') : 'stdio';
    io.out(`Connected ${client} to BrudOS MCP (${serverName}, ${modeLabel}).\nConfig: ${targetPath}\n`);
    if (httpUrl && client === 'claude') {
      io.out('Quit and reopen Claude Desktop to load the updated MCP server.\n');
    } else if (httpUrl) {
      io.out(`Set BRUD_MCP_TOKEN from ${resolvedTokenFile} in your shell or ${client} environment, then restart ${client}.\n`);
    }
    if (backupPath) {
      io.out(`Backup: ${backupPath}\n`);
    }
  }

  return 0;
}
