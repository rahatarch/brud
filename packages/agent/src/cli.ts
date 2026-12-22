#!/usr/bin/env node
import { serveStdio } from './mcp.js';
import { runSetup } from './setup.js';

function fail(error: unknown): void {
  process.stderr.write(`brud-agent failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}

const argv = process.argv.slice(2);

if (argv[0] === 'setup') {
  runSetup(argv.slice(1)).then((code) => {
    process.exitCode = code;
  }).catch(fail);
} else {
  serveStdio().catch(fail);
}
