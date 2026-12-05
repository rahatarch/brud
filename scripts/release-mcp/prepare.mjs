#!/usr/bin/env node
// Step 1 of an @brud/mcp release: bump the package version and commit. Publishes nothing, tags nothing.
//   node scripts/release-mcp/prepare.mjs <version> [--dry-run]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, parseArgs } from './lib/args.mjs';
import { git, failIfAny, run } from './lib/exec.mjs';
import { TAG_PREFIX, checkMcp, checkNotes, loadMcp, notesPath, readNotes, tagFor, writeJson } from './lib/mcp.mjs';
import { archiveFragments, assembleNotes, extractChangesSection, updateChangelog } from '../release/lib/assemble-notes.mjs';
import { compare, isValid } from './lib/semver.mjs';

const args = parseArgs(process.argv.slice(2));
const version = args._[0];
const dry = Boolean(args['dry-run']);
const summary = typeof args.summary === 'string' ? args.summary : undefined;
const problems = [];

if (git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() === 'main') {
  failIfAny('Refusing to prepare a release on main.', ['Create a release branch first.']);
}

if (!version || !isValid(version)) {
  failIfAny('Usage: node scripts/release-mcp/prepare.mjs <version>', [`"${version ?? ''}" is not a valid version (x.y.z or x.y.z-beta.1)`]);
}
const mcp = loadMcp(ROOT);
const current = mcp.json.version;
if (compare(version, current) <= 0) problems.push(`${version} must be greater than the current @brud/mcp version ${current}`);
if (git(['status', '--porcelain']).stdout.trim()) problems.push('the working tree has uncommitted changes; commit or stash them first');
git(['fetch', 'origin', '--tags', '--quiet']);
const tag = tagFor(version);
if (git(['tag', '--list', tag]).stdout.trim() || git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`]).stdout.trim()) problems.push(`tag ${tag} already exists`);
let notes = readNotes(ROOT, version);
let assembled = false;
if (notes === null) {
  notes = assembleNotes('mcp', version, 'Brud MCP', { root: ROOT, summary });
  assembled = notes !== null;
}
const priorTags = git(['tag', '--list', `${TAG_PREFIX}*`]).stdout.split('\n').filter(Boolean);
if (notes !== null) problems.push(...checkNotes(notes, version, { first: priorTags.length === 0 }));
failIfAny(`Cannot prepare MCP ${version}:`, problems);

if (dry) {
  console.log(`Dry run: @brud/mcp ${current} -> ${version} would update packages/mcp/package.json and package-lock.json.`);
  if (assembled) {
    console.log(`\nAssembled release notes preview (docs/release-notes/${tag}.md):\n\n${notes}`);
  }
  process.exit(0);
}

mcp.json.version = version;
writeJson(mcp.file, mcp.json);
run('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: ROOT });
const after = checkMcp(ROOT, { version });
if (after.length) {
  git(['checkout', '--', '.']);
  failIfAny('The bump left the tree inconsistent, so it was reverted:', after);
}
const toStage = ['packages/mcp/package.json', 'package-lock.json'];
if (assembled) {
  const targetNotes = notesPath(ROOT, version);
  mkdirSync(dirname(targetNotes), { recursive: true });
  writeFileSync(targetNotes, notes, 'utf8');
  toStage.push(targetNotes);
  const changesText = extractChangesSection('mcp', { root: ROOT });
  if (changesText) {
    const clPath = join(ROOT, 'packages', 'mcp', 'CHANGELOG.md');
    updateChangelog(clPath, version, new Date().toISOString().slice(0, 10), changesText);
    toStage.push(clPath);
  }
  archiveFragments('mcp', tag, ROOT);
  toStage.push('.changes');
}
git(['add', '--', ...toStage]);
git(['commit', '-m', `release(mcp): ${tag}`, '-m', `Bump @brud/mcp from ${current} to ${version}.`]);
console.log(`\nCommitted "release(mcp): ${tag}".`);
