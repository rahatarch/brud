#!/usr/bin/env node
// Packs the core packages and Rust crates once, checks the archives, and writes SHA256SUMS and a manifest.
//   node scripts/release/pack.mjs [--out dir] [--skip-cli]
//   node scripts/release/pack.mjs --from-registry <version> [--out dir]   (adopt what is on npm and crates.io)
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT, parseArgs } from './lib/args.mjs';
import { failIfAny, run } from './lib/exec.mjs';
import { loadCore, publishOrder } from './lib/packages.mjs';
import { sha256Hex, sriSha512, verifySums, writeSums } from './lib/integrity.mjs';

const args = parseArgs(process.argv.slice(2));
const out = resolve(args.out ?? join(ROOT, 'dist-release'));
const fromRegistry = args['from-registry'];
const core = publishOrder(loadCore(ROOT));
const version = fromRegistry ?? core[0].json.version;

const CRATES = ['crates/brud-sdk', 'crates/brud-daemon-client'];
const CRATE_USER_AGENT = 'brud-release-pack (https://github.com/rahatarch/brud)';
const fileName = (name, v) => `${name.replace('@', '').replace('/', '-')}-${v}.tgz`;
const FORBIDDEN = [
  [/\.test\.[cm]?[jt]s$/, 'a test file'],
  [/\.map$/, 'a source map'],
  [/(^|\/)\.env/, 'an env file'],
  [/\.internal_docs/, 'the internal ledger'],
  [/(^|\/)node_modules\//, 'node_modules'],
  [/(^|\/)\.git(\/|$)/, 'git data'],
];

function listTarball(file) {
  return run('tar', ['-tzf', file]).stdout.split('\n').map((l) => l.trim()).filter(Boolean);
}

function checkTarball(pkg, file) {
  const problems = [];
  const files = listTarball(file);
  const has = (p) => files.includes(`package/${p}`);
  for (const required of ['package.json', 'README.md', 'LICENSE']) {
    if (!has(required)) problems.push(`${pkg.json.name}: ${required} is missing from the tarball`);
  }
  const main = (pkg.json.main ?? '').replace(/^\.\//, '');
  if (main && !has(main)) problems.push(`${pkg.json.name}: main (${main}) is missing from the tarball`);
  for (const f of files) {
    for (const [re, what] of FORBIDDEN) {
      if (re.test(f)) problems.push(`${pkg.json.name}: tarball contains ${what} (${f})`);
    }
  }
  if (pkg.json.name === '@brud/kernel') {
    const natives = files.filter((f) => /services\/WasmCage\/native\/.+\.node$/.test(f));
    if (natives.length !== 5) problems.push(`@brud/kernel: expected 5 cage binaries, found ${natives.length}`);
  }
  return { problems, files };
}

function readCrateMeta(crateDir) {
  const cargoPath = join(ROOT, crateDir, 'Cargo.toml');
  if (!existsSync(cargoPath)) throw new Error(`${crateDir}: Cargo.toml is missing`);
  const cargo = readFileSync(cargoPath, 'utf8');
  const name = cargo.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
  const crateVersion = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  if (!name || !crateVersion) throw new Error(`${crateDir}: Cargo.toml is missing a package name or version`);
  return { dir: crateDir, cargoPath, name, version: crateVersion };
}

async function fetchPublishedCrate(meta, version, dest) {
  const base = `https://crates.io/api/v1/crates/${encodeURIComponent(meta.name)}/${encodeURIComponent(version)}`;
  const headers = { 'User-Agent': CRATE_USER_AGENT };
  const infoResponse = await fetch(base, { headers });
  if (!infoResponse.ok) throw new Error(`crates.io metadata for ${meta.name}@${version} returned HTTP ${infoResponse.status}`);
  const info = await infoResponse.json();
  const published = info?.version;
  if (!published || published.num !== version) {
    throw new Error(`crates.io has no ${meta.name}@${version} (found ${published?.num ?? 'nothing'})`);
  }
  const downloadResponse = await fetch(`${base}/download`, { headers, redirect: 'follow' });
  if (!downloadResponse.ok) throw new Error(`crates.io download for ${meta.name}@${version} returned HTTP ${downloadResponse.status}`);
  writeFileSync(dest, Buffer.from(await downloadResponse.arrayBuffer()));
  if (!published.checksum) throw new Error(`crates.io metadata for ${meta.name}@${version} has no checksum`);
  const actual = sha256Hex(dest);
  if (actual !== published.checksum) {
    throw new Error(`${meta.name}@${version}: downloaded crate sha256 does not match the published checksum`);
  }
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const problems = [];
const entries = [];
for (const pkg of core) {
  const name = pkg.json.name;
  const file = fileName(name, version);
  if (fromRegistry) {
    run('npm', ['pack', `${name}@${version}`, '--pack-destination', out], { cwd: out });
    const published = run('npm', ['view', `${name}@${version}`, 'dist.integrity', '--prefer-online']).stdout.trim();
    if (sriSha512(join(out, file)) !== published) problems.push(`${name}: downloaded tarball does not match the registry integrity`);
  } else {
    run('npm', ['pack', '--pack-destination', out], { cwd: join(ROOT, pkg.dir) });
  }
  const path = join(out, file);
  const checked = checkTarball(pkg, path);
  problems.push(...checked.problems);
  entries.push({
    name,
    version,
    file,
    sha256: sha256Hex(path),
    integrity: sriSha512(path),
    size: statSync(path).size,
    fileCount: checked.files.length,
  });
  console.log(`  packed ${file} (${(statSync(path).size / 1024).toFixed(1)} kB, ${checked.files.length} files)`);
}

if (!args['skip-cli']) {
  const cliDir = join(ROOT, 'packages', 'cli');
  const testOnly = join(out, 'test-only');
  mkdirSync(testOnly, { recursive: true });
  run('npm', ['pack', '--pack-destination', testOnly], { cwd: cliDir });
  console.log('  packed the CLI tarball (test driver only, never published)');
}

failIfAny('The tarballs failed their checks:', problems);

const crateEntries = [];
const crateProblems = [];
for (const crateDir of CRATES) {
  let meta;
  try {
    meta = readCrateMeta(crateDir);
  } catch (e) {
    crateProblems.push(e.message);
    continue;
  }
  if (meta.version !== version) {
    crateProblems.push(`${meta.name}: Cargo.toml version is ${meta.version}, expected ${version}`);
    continue;
  }
  const file = `${meta.name}-${version}.crate`;
  const dest = join(out, file);
  try {
    if (fromRegistry) {
      await fetchPublishedCrate(meta, version, dest);
    } else {
      run('cargo', ['package', '--manifest-path', meta.cargoPath, '--no-verify']);
      const src = join(ROOT, crateDir, 'target', 'package', file);
      if (!existsSync(src)) throw new Error(`${meta.name}: cargo package did not produce ${src}`);
      copyFileSync(src, dest);
    }
  } catch (e) {
    crateProblems.push(e.message);
    continue;
  }
  crateEntries.push({
    name: meta.name,
    version,
    file,
    sha256: sha256Hex(dest),
    integrity: sriSha512(dest),
    size: statSync(dest).size,
  });
  console.log(`  packed ${file} (${(statSync(dest).size / 1024).toFixed(1)} kB)`);
}
failIfAny('The crates failed their checks:', crateProblems);

writeSums(out, [...entries, ...crateEntries].map((e) => e.file));
writeFileSync(join(out, 'release-manifest.json'), `${JSON.stringify({ version, packages: entries, crates: crateEntries }, null, 2)}\n`);
failIfAny('SHA256SUMS does not verify:', verifySums(out));
console.log(`Packed ${entries.length} packages and ${crateEntries.length} crates for ${version} into ${out}`);
