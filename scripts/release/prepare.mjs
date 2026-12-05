#!/usr/bin/env node
// Step 1 of a release: bump every version and commit. Publishes nothing, tags nothing.
//   npm run release:prepare -- <version> [--dry-run]
// Needs docs/release-notes/v<version>.md to exist already (merge it first).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, parseArgs } from './lib/args.mjs';
import { git, failIfAny, run } from './lib/exec.mjs';
import { CONTRACT_FILE, bumpManifest, checkVersions, loadCore, loadWorkspaceManifests, readJson, updateContract, writeJson } from './lib/packages.mjs';
import { checkNotes, notesPath, readNotes } from './lib/notes.mjs';
import { archiveFragments, assembleNotes, extractChangesSection, updateChangelog } from './lib/assemble-notes.mjs';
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
  failIfAny('Usage: npm run release:prepare -- <version>', [`"${version ?? ''}" is not a valid version (x.y.z or x.y.z-beta.1)`]);
}
const core = loadCore(ROOT);
const current = core[0].json.version;
if (compare(version, current) <= 0) problems.push(`${version} must be greater than the current version ${current}`);

if (git(['status', '--porcelain']).stdout.trim()) problems.push('the working tree has uncommitted changes; commit or stash them first');
git(['fetch', 'origin', '--tags', '--quiet']);
const tagTaken = git(['tag', '--list', `v${version}`]).stdout.trim() ||
  git(['ls-remote', '--tags', 'origin', `refs/tags/v${version}`]).stdout.trim();
if (tagTaken) problems.push(`tag v${version} already exists`);

let notes = readNotes(ROOT, version);
let assembled = false;
if (notes === null) {
  notes = assembleNotes('core', version, 'BrudOS', { root: ROOT, summary });
  assembled = notes !== null;
}
const priorTags = git(['tag', '--list', 'v*']).stdout.split('\n').filter(Boolean);
if (notes === null) problems.push(`write and commit the release notes first (or add Change Fragments under .changes/unreleased/): ${notesPath(ROOT, version).replace(ROOT, '.')}`);
else problems.push(...checkNotes(notes, version, { first: priorTags.length === 0 }));

failIfAny(`Cannot prepare ${version}:`, problems);

if (dry) {
  console.log(`Dry run: ${current} -> ${version} would update root package.json, ${core.length} core packages, every internal range, ${CONTRACT_FILE}, crates/brud-sdk/Cargo.toml, crates/brud-daemon-client/Cargo.toml, and package-lock.json.`);
  if (assembled) {
    console.log(`\nAssembled release notes preview (docs/release-notes/v${version}.md):\n\n${notes}`);
  }
  process.exit(0);
}

const changedFiles = [];
const rootManifestPath = join(ROOT, 'package.json');
if (existsSync(rootManifestPath)) {
  const rootManifest = readJson(rootManifestPath);
  if (rootManifest.version !== version) {
    rootManifest.version = version;
    writeJson(rootManifestPath, rootManifest);
    changedFiles.push(rootManifestPath);
  }
}

const coreNames = new Set(core.map((p) => p.json.name));
for (const m of loadWorkspaceManifests(ROOT)) {
  const before = JSON.stringify(m.json);
  bumpManifest(m.json, version, coreNames);
  if (JSON.stringify(m.json) !== before) {
    writeJson(m.file, m.json);
    changedFiles.push(m.file);
  }
}
const contract = join(ROOT, CONTRACT_FILE);
writeFileSync(contract, updateContract(readFileSync(contract, 'utf8'), version));
changedFiles.push(contract);
for (const relCargo of ['crates/brud-sdk/Cargo.toml', 'crates/brud-daemon-client/Cargo.toml']) {
  const cargoPath = join(ROOT, relCargo);
  if (existsSync(cargoPath)) {
    writeFileSync(cargoPath, readFileSync(cargoPath, 'utf8').replace(/^version\s*=\s*"[^"]+"/m, `version = "${version}"`));
    changedFiles.push(cargoPath);
  }
}
run('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: ROOT });
changedFiles.push(join(ROOT, 'package-lock.json'));

const after = checkVersions(ROOT, { version });
if (after.length) {
  git(['checkout', '--', '.']);
  failIfAny('The bump left the tree inconsistent, so it was reverted:', after);
}

if (assembled) {
  const targetNotes = notesPath(ROOT, version);
  mkdirSync(dirname(targetNotes), { recursive: true });
  writeFileSync(targetNotes, notes, 'utf8');
  changedFiles.push(targetNotes);

  const changesText = extractChangesSection('core', { root: ROOT });
  if (changesText) {
    const today = new Date().toISOString().slice(0, 10);
    for (const pkg of core) {
      const clPath = join(ROOT, pkg.dir, 'CHANGELOG.md');
      updateChangelog(clPath, version, today, changesText);
      changedFiles.push(clPath);
    }
  }
  archiveFragments('core', `v${version}`, ROOT);
  changedFiles.push(join(ROOT, '.changes'));
}

git(['add', '--', ...new Set(changedFiles)]);
git(['commit', '-m', `release: v${version}`, '-m', `Bump the BrudOS root and core packages (protocol, kernel, sdk, daemon) from ${current} to ${version}.`]);
console.log(`\nCommitted "release: v${version}".`);
console.log('Next:');
console.log('  1. Push it (or open a pull request) and wait for CI to pass.');
console.log(`  2. Once it is on main: npm run release:tag -- ${version} --push`);
