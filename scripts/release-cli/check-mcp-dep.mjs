#!/usr/bin/env node
// Fails closed if @brud/mcp at the version declared in packages/cli/package.json is not on npm.
import { ROOT } from './lib/args.mjs';
import { run } from './lib/exec.mjs';
import { assertMcpDependencyPublished } from './lib/cli.mjs';

assertMcpDependencyPublished(ROOT, run);
console.log('Verified @brud/mcp dependency is published on npm.');
