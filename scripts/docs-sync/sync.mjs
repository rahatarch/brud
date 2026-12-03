#!/usr/bin/env node
// Syncs or verifies mirrored package docs against docs-next/.
//   node scripts/docs-sync/sync.mjs [--check]
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPages, loadMap, mirror } from './lib/sync.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAP_PATH = join(ROOT, 'scripts', 'docs-sync', 'packages.json');
const checkMode = process.argv.includes('--check');

let failed = false;
function fail(pkg, reason) {
  console.error(`${pkg}: ${reason}`);
  failed = true;
}

let map;
try {
  map = loadMap(MAP_PATH);
} catch (error) {
  fail('packages.json', error instanceof Error ? error.message : String(error));
  process.exit(1);
}

for (const pkg of map.adopted) {
  const entry = map.packages[pkg];
  const missing = checkPages(join(ROOT, entry.source));
  if (missing.length > 0) {
    fail(pkg, `missing required pages: ${missing.join(', ')}`);
  }
}

if (failed) {
  process.exit(1);
}

for (const [pkg, entry] of Object.entries(map.packages)) {
  try {
    mirror(join(ROOT, entry.source), join(ROOT, entry.target));
  } catch (error) {
    fail(pkg, error instanceof Error ? error.message : String(error));
  }
}

if (failed) {
  process.exit(1);
}

if (checkMode) {
  const git = spawnSync('git', ['status', '--porcelain', '--', 'docs-next'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (git.status !== 0) {
    fail('docs-next', git.stderr.trim() || 'git status failed');
    process.exit(1);
  }
  const dirty = git.stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (dirty.length > 0) {
    for (const line of dirty) {
      fail('docs-next', `stale or untracked mirror file (${line.trim()})`);
    }
    process.exit(1);
  }
}

console.log(checkMode ? 'Docs check passed.' : 'Docs sync complete.');
