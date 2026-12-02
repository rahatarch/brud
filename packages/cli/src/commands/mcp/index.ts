import { resolve } from 'node:path';
import { flagText, type FlagSpec, type ParsedArgs } from '../../core/args.js';
import type { Io } from '../../core/io.js';
import type { Style } from '../../core/report.js';

export const MCP_FLAGS: FlagSpec = {
  boolean: ['help'],
  value: ['config', 'home', 'client'],
};

export async function runMcp(_io: Io, _style: Style, args: ParsedArgs): Promise<number> {
  const mcpModule = await import('@brud/mcp');
  const configArg = flagText(args, 'config');
  const homeArg = flagText(args, 'home');
  const clientArg = flagText(args, 'client');

  const config = mcpModule.loadMcpConfig(configArg ?? process.cwd());
  const home = homeArg ?? config.home ?? resolve(process.cwd(), '.brud');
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
