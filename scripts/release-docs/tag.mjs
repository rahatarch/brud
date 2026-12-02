#!/usr/bin/env node
// Step 2 of a versioned docs release: tag the release commit on main.
//   npm run release:docs:tag -- <version> [--push] [--sign]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, parseArgs } from '../release/lib/args.mjs';
import { git, failIfAny } from '../release/lib/exec.mjs';
import { isValid } from '../release/lib/semver.mjs';

const args = parseArgs(process.argv.slice(2));
const version = args._[0];
if (!version || !isValid(version)) {
  failIfAny('Usage: npm run release:docs:tag -- <version> [--push] [--sign]', [
    `"${version ?? ''}" is not a valid semver version (expected e.g. 0.0.2)`,
  ]);
}

const tag = `docs-v${version}`;
const problems = [];

if (git(['status', '--porcelain']).stdout.trim()) {
  problems.push('the working tree has uncommitted changes');
}
git(['fetch', 'origin', '--tags', '--quiet']);
const head = git(['rev-parse', 'HEAD']).stdout.trim();
const main = git(['rev-parse', 'origin/main']).stdout.trim();
if (head !== main) {
  problems.push('HEAD is not the same commit as origin/main; check out and pull main first');
}
if (
  git(['tag', '--list', tag]).stdout.trim() ||
  git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`]).stdout.trim()
) {
  problems.push(`${tag} already exists; never move or reuse a tag`);
}

const notesPath = join(ROOT, 'docs', 'release-notes', `${tag}.md`);
if (!existsSync(notesPath)) {
  problems.push(`docs/release-notes/${tag}.md is missing`);
} else if (!readFileSync(notesPath, 'utf8').trim()) {
  problems.push(`docs/release-notes/${tag}.md is empty`);
}

failIfAny(`Cannot tag ${tag}:`, problems);

git(['tag', args.sign ? '-s' : '-a', tag, '-m', `BrudOS Docs ${version}`]);
console.log(`Created annotated tag ${tag} on ${head.slice(0, 8)}.`);
if (args.push) {
  git(['push', 'origin', tag]);
  console.log(`Pushed ${tag}. The versioned docs release workflow is starting.`);
} else {
  console.log(`Push it when ready: git push origin ${tag}`);
}
