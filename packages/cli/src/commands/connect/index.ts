import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { flagOn, flagText, UsageError, type FlagSpec, type ParsedArgs } from '../../core/args.js';
import type { Io } from '../../core/io.js';
import type { Style } from '../../core/report.js';

export const CONNECT_FLAGS: FlagSpec = {
  boolean: ['help', 'json'],
  value: ['home', 'name', 'config-file'],
};

type SupportedClient = 'claude' | 'cursor' | 'windsurf';

export function resolveClientConfigPath(client: SupportedClient, platform = process.platform, homeDir = homedir()): string {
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

export async function runConnect(io: Io, _style: Style, args: ParsedArgs): Promise<number> {
  const clientRaw = args.positionals[0]?.toLowerCase();
  if (clientRaw !== 'claude' && clientRaw !== 'cursor' && clientRaw !== 'windsurf') {
    throw new UsageError('Usage: brud connect <claude|cursor|windsurf> [--home <dir>] [--name <serverName>]');
  }

  const client: SupportedClient = clientRaw;
  const serverName = flagText(args, 'name') ?? 'brud';
  const brudHome = resolve(flagText(args, 'home') ?? process.env.BRUD_DAEMON_HOME ?? join(process.cwd(), '.brud'));
  const targetPath = resolve(flagText(args, 'config-file') ?? resolveClientConfigPath(client));

  mkdirSync(dirname(targetPath), { recursive: true });

  let backupPath: string | undefined;
  let existing: Record<string, unknown> = {};
  if (existsSync(targetPath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let candidate = `${targetPath}.${stamp}.bak`;
    let suffix = 1;
    while (existsSync(candidate)) {
      candidate = `${targetPath}.${stamp}-${suffix}.bak`;
      suffix++;
    }
    backupPath = candidate;
    copyFileSync(targetPath, backupPath);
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

  mcpServers[serverName] = {
    command: 'npx',
    args: ['@brud/cli', 'mcp', '--home', brudHome, '--client', client],
  };

  const next = { ...existing, mcpServers };
  writeFileSync(targetPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');

  if (flagOn(args, 'json')) {
    io.out(`${JSON.stringify({ ok: true, client, serverName, configPath: targetPath, ...(backupPath ? { backupPath } : {}) })}\n`);
  } else {
    io.out(`Connected ${client} to BrudOS MCP (${serverName}).\nConfig: ${targetPath}\n`);
    if (backupPath) {
      io.out(`Backup: ${backupPath}\n`);
    }
  }

  return 0;
}
