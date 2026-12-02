import { join, resolve } from 'node:path';
import { flagOn, flagText, type FlagSpec, type ParsedArgs } from '../../core/args.js';
import type { Io } from '../../core/io.js';
import type { Style } from '../../core/report.js';

export const MCP_FLAGS: FlagSpec = {
  boolean: ['help', 'rotate-token'],
  value: ['config', 'home', 'client', 'token-file', 'url', 'app-name'],
};

export async function runMcp(io: Io, _style: Style, args: ParsedArgs): Promise<number> {
  const mcpModule = await import('@brud/mcp');
  const configArg = flagText(args, 'config');
  const homeArg = flagText(args, 'home');
  const clientArg = flagText(args, 'client');
  const tokenFileArg = flagText(args, 'token-file');
  const urlArg = flagText(args, 'url');
  const appNameArg = flagText(args, 'app-name');

  const cwd = io.cwd ?? process.cwd();
  const config = mcpModule.loadMcpConfig(configArg ? resolve(cwd, configArg) : cwd);
  const home = homeArg ? resolve(cwd, homeArg) : config.home ?? resolve(cwd, '.brud');

  if (flagOn(args, 'rotate-token')) {
    const tokenPath = tokenFileArg ? resolve(cwd, tokenFileArg) : join(home, 'mcp-http.token');
    mcpModule.rotateOwnerTokenFile(tokenPath);
    io.out(`Rotated MCP HTTP bearer token at ${tokenPath}. Re-run \`brud connect\` to update client configs.\n`);
    return 0;
  }

  if (urlArg) {
    const relay = await mcpModule.startStdioHttpRelay({
      url: urlArg,
      home,
      ...(tokenFileArg ? { tokenPath: resolve(cwd, tokenFileArg) } : {}),
      ...(appNameArg ? { appName: appNameArg } : {}),
      stdin: process.stdin,
      stdout: process.stdout,
      stderr: process.stderr,
    });
    if (relay.exitedImmediately) {
      return 0;
    }
    const closeRelay = () => void relay.close();
    process.once('SIGINT', closeRelay);
    process.once('SIGTERM', closeRelay);
    await relay.done;
    return 0;
  }

  const logger = new mcpModule.McpLogger();

  const handle = await mcpModule.startStdioMcpBridge({
    config,
    home,
    ...(clientArg ? { defaultClientName: clientArg } : {}),
    logger,
  });

  await new Promise<void>((resolveExit) => {
    const closeAll = async () => {
      await handle.stdio.close();
      await handle.executor.close();
      await handle.panel.close();
      resolveExit();
    };
    process.once('SIGINT', () => void closeAll());
    process.once('SIGTERM', () => void closeAll());
    process.stdin.once('end', () => void closeAll());
  });

  return 0;
}
