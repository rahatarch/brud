#!/usr/bin/env node
import { loadMcpConfig } from './config.js';
import { McpLogger } from './logger.js';
import { startStdioMcpBridge } from './server.js';

function readArg(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index >= 0 && index + 1 < argv.length) {
    return argv[index + 1];
  }
  return undefined;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const configArg = readArg(argv, '--config');
  const homeArg = readArg(argv, '--home');
  const clientArg = readArg(argv, '--client');

  const config = loadMcpConfig(configArg ?? process.cwd());
  const logger = new McpLogger();

  const handle = await startStdioMcpBridge({
    config,
    ...(homeArg ? { home: homeArg } : {}),
    ...(clientArg ? { defaultClientName: clientArg } : {}),
    logger,
  });

  const shutdown = async () => {
    await handle.stdio.close();
    await handle.executor.close();
    await handle.panel.close();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

main().catch((error: unknown) => {
  process.stderr.write(`[brud-mcp] Fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
});
