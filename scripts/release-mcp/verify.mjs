#!/usr/bin/env node
// Pre-flight checks for an @brud/mcp release. Runs locally and as the first CI job.
//   node scripts/release-mcp/verify.mjs [--version X] [--tag mcp-vX] [--ci] [--github-output file]
import { appendFileSync } from 'node:fs';
import { ROOT, parseArgs } from './lib/args.mjs';
import { git, failIfAny, run } from './lib/exec.mjs';
import { TAG_PREFIX, checkMcp, checkNotes, checkVersionNotOnNpm, loadMcp, readNotes } from './lib/mcp.mjs';
import { distTag, isPrerelease } from './lib/semver.mjs';

const args = parseArgs(process.argv.slice(2));
const tag = args.tag;
const version = args.version ?? (tag ? tag.replace(new RegExp(`^${TAG_PREFIX}`), '') : undefined);
const problems = [...checkMcp(ROOT, { version, tag })];
const expected = version ?? loadMcp(ROOT).json.version;

const priorTags = git(['tag', '--list', `${TAG_PREFIX}*`, '--sort=-v:refname']).stdout
  .split('\n').map((t) => t.trim()).filter((t) => t && t !== `${TAG_PREFIX}${expected}`);
const first = priorTags.length === 0;
const notes = readNotes(ROOT, expected);
if (notes !== null) problems.push(...checkNotes(notes, expected, { first }));

if (args.ci && tag) {
  const type = git(['cat-file', '-t', `refs/tags/${tag}`], { check: false }).stdout.trim();
  if (type !== 'tag') problems.push(`${tag} must be an annotated tag (found: ${type || 'none'})`);
  const commit = git(['rev-list', '-n', '1', tag]).stdout.trim();
  const head = git(['rev-parse', 'HEAD']).stdout.trim();
  if (commit !== head) problems.push(`${tag} points at ${commit.slice(0, 8)}, but the checkout is ${head.slice(0, 8)}`);
  const onMain = git(['merge-base', '--is-ancestor', commit, 'origin/main'], { check: false }).status === 0;
  if (!onMain) problems.push(`${tag} is not on main`);
}

problems.push(...checkVersionNotOnNpm(expected, run));

failIfAny(`MCP release ${expected} is not ready:`, problems);

const summary = {
  version: expected,
  prerelease: String(isPrerelease(expected)),
  dist_tag: distTag(expected),
  previous_tag: priorTags[0] ?? '',
  first: String(first),
};
console.log(`MCP release ${expected} is ready.`);
for (const [k, v] of Object.entries(summary)) console.log(`  ${k}: ${v}`);
if (args['github-output']) appendFileSync(args['github-output'], `${Object.entries(summary).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
