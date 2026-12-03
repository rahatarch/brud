#!/usr/bin/env node
// Publishes the tested @brud/mcp tarball to npm with smart auth selection:
// - Existing package on npm -> OIDC trusted publishing (--provenance, no token read).
// - Brand-new package on npm -> one-time bootstrap using NPM_TOKEN via NODE_AUTH_TOKEN (fail closed).
//   node scripts/release-mcp/publish.mjs --dir dist-release-mcp [--dry-run]
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from './lib/args.mjs';
import { selectPublishAuth } from './lib/auth.mjs';
import { run } from './lib/exec.mjs';
import { verifySums } from './lib/integrity.mjs';
import { decide } from './lib/publish-plan.mjs';
import { distTag } from './lib/semver.mjs';

const args = parseArgs(process.argv.slice(2));
const dir = resolve(args.dir ?? 'dist-release-mcp');
const dry = Boolean(args['dry-run']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sumProblems = verifySums(dir);
if (sumProblems.length) { console.error(`Refusing to publish: ${sumProblems.join('; ')}`); process.exit(1); }
const { version, packages } = JSON.parse(readFileSync(join(dir, 'release-manifest.json'), 'utf8'));
const [pkg] = packages;
const tag = distTag(version);

function registryIntegrity() {
  const r = run('npm', ['view', `${pkg.name}@${version}`, 'dist.integrity', '--prefer-online'], { check: false });
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  if (/E404|404/.test(`${r.stdout}${r.stderr}`)) return null;
  throw new Error(`could not read ${pkg.name}@${version} from the registry:\n${r.stderr}`);
}

const auth = selectPublishAuth({
  pkgName: pkg.name,
  runFn: run,
  getToken: () => process.env.NPM_TOKEN,
  inCi: Boolean(process.env.GITHUB_ACTIONS),
});
console.log(`Auth selection: ${auth.reason}`);

console.log(`Publishing ${pkg.name}@${version} with dist-tag "${tag}"${dry ? ' (dry run)' : ''}`);
const action = decide(pkg.integrity, dry ? null : registryIntegrity());
if (action === 'conflict') {
  console.error(`\n${pkg.name}@${version} already exists on npm with different contents.`);
  console.error('Never overwrite a release. Choose a new version and run the release again.');
  process.exit(1);
}
if (action === 'skip') {
  console.log(`  [skip] ${pkg.name}@${version} is already published, identical bytes`);
  process.exit(0);
}

const publishArgs = ['publish', join(dir, pkg.file), '--access', 'public', '--tag', tag];
if (auth.useProvenance) publishArgs.push('--provenance');
if (dry) publishArgs.push('--dry-run');

const childEnv = { ...process.env };
if (auth.mode === 'oidc') {
  delete childEnv.NPM_TOKEN;
  delete childEnv.NODE_AUTH_TOKEN;
} else {
  childEnv.NODE_AUTH_TOKEN = auth.nodeAuthToken;
}

run('npm', publishArgs, { inherit: true, env: childEnv });
if (!dry) {
  const deadline = Date.now() + 15 * 60_000;
  for (;;) {
    const seen = registryIntegrity();
    if (seen === pkg.integrity) break;
    if (seen !== null) throw new Error(`${pkg.name}@${version} is on the registry with different bytes (${seen})`);
    if (Date.now() > deadline) throw new Error(`${pkg.name}@${version} did not appear on the registry within 15 minutes`);
    await sleep(15_000);
  }
  const tags = JSON.parse(run('npm', ['view', pkg.name, 'dist-tags', '--json', '--prefer-online']).stdout);
  if (tags[tag] !== version) { console.error(`${pkg.name}: dist-tag "${tag}" is ${tags[tag]}, expected ${version}`); process.exit(1); }
}
console.log(`  [ok] ${pkg.name}@${version}`);
