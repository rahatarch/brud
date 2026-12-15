#!/usr/bin/env node
import { serveStdio } from './mcp.js';

serveStdio().catch((error: unknown) => {
  process.stderr.write(`brud-agent failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
