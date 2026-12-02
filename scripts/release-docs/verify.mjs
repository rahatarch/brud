#!/usr/bin/env node
// Step 1 of a versioned docs release: verify docs-next/, release notes, and tag availability.
//   npm run release:docs:verify -- <version>
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, parseArgs } from '../release/lib/args.mjs';
import { git, failIfAny } from '../release/lib/exec.mjs';
import { isValid } from '../release/lib/semver.mjs';

const args = parseArgs(process.argv.slice(2));
const version = args._[0];
if (!version || !isValid(version)) {
  failIfAny('Usage: npm run release:docs:verify -- <version>', [
    `"${version ?? ''}" is not a valid semver version (expected e.g. 0.0.2)`,
  ]);
}

const tag = `docs-v${version}`;
const problems = [];

if (!existsSync(join(ROOT, 'docs-next'))) {
  problems.push('docs-next/ directory is missing');
}

const notesPath = join(ROOT, 'docs', 'release-notes', `${tag}.md`);
if (!existsSync(notesPath)) {
  problems.push(`docs/release-notes/${tag}.md is missing`);
} else if (!readFileSync(notesPath, 'utf8').trim()) {
  problems.push(`docs/release-notes/${tag}.md is empty`);
}

if (
  git(['tag', '--list', tag]).stdout.trim() ||
  git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`]).stdout.trim()
) {
  problems.push(`${tag} already exists; never move or reuse a tag`);
}

failIfAny(`Docs release verification failed for ${version}:`, problems);
console.log(`Docs release ${tag} verified: docs-next/ and docs/release-notes/${tag}.md are ready.`);
