#!/usr/bin/env node
// Validates Change Fragments under .changes/unreleased/ against docs/standards/release-management.md.
// Usage: node scripts/check-changes.mjs [--base <ref>]

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const UNRELEASED_DIR = join(REPO_ROOT, '.changes', 'unreleased');

const ALLOWED_TYPES = new Set(['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security']);
const ALLOWED_BUMPS = new Set(['patch', 'minor', 'major']);
const FORBIDDEN_COMPONENTS = new Set([
  'scripts',
  'ci',
  'repo',
  'workflow',
  'workflows',
  'internal',
  'tooling',
  'docs',
  'chore',
  'githooks',
  'hooks',
  'benchmarks',
]);
const IDENTIFIER_RE = /^[a-z0-9][a-z0-9-]*$/;
const FILENAME_RE = /^[a-z0-9][a-z0-9-]*\.md$/;
const REQUIRED_PATH_RE = /^(packages|crates)\//;
const EXEMPT_DOC_RE = /(^|\/)(README|CHANGELOG)\.md$|\.md$/i;
const RELEASE_MANIFEST_RE = /(^|\/)(package\.json|package-lock\.json|Cargo\.toml|Cargo\.lock|CHANGELOG\.md)$/;
const APP_SOURCE_RE = /^(packages|crates)\/.*\/src\//;

const LEAK_PATTERNS = [
  [/\.internal_docs/, 'mentions .internal_docs'],
  [/(^|[\s(`"'])\/(home|media|Users|mnt|sessions|tmp)\//, 'contains a machine-specific path'],
  [/\bnpm_[A-Za-z0-9]{20,}/, 'looks like it contains an npm token'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/, 'looks like it contains a GitHub token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'contains a private key'],
];
const PLACEHOLDER_RE = /\b(TODO|TBD|FIXME)\b|<(component|version|pr|issue|number|short-kebab-summary)>/i;

function git(args) {
  return spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' });
}

function parseFlagArg(argv, flag) {
  const idx = argv.indexOf(flag);
  if (idx !== -1 && argv[idx + 1]) {
    return argv[idx + 1];
  }
  return null;
}

function resolveBaseRef(explicitBase) {
  const candidates = [];
  if (explicitBase) candidates.push(explicitBase);
  if (process.env.GITHUB_BASE_REF) candidates.push(`origin/${process.env.GITHUB_BASE_REF}`);
  candidates.push('origin/main', 'main', 'HEAD~1');

  for (const ref of candidates) {
    const res = git(['rev-parse', '--verify', '--quiet', ref]);
    if (res.status === 0) return ref;
  }
  return null;
}

function collectChangedFiles(baseRef, headRef = 'HEAD') {
  const changed = new Set();

  if (baseRef) {
    const diff = git(['diff', '--name-only', `${baseRef}...${headRef}`]);
    if (diff.status === 0) {
      for (const line of diff.stdout.split('\n')) {
        const trimmed = line.trim();
        if (trimmed) changed.add(trimmed);
      }
    }
  }

  if (headRef === 'HEAD') {
    const status = git(['status', '--porcelain', '-uall']);
    if (status.status === 0) {
      for (const line of status.stdout.split('\n')) {
        if (!line.trim()) continue;
        const file = line.slice(3).trim().replace(/^.* -> /, '');
        if (file) changed.add(file);
      }
    }
  }

  return [...changed].sort();
}

function isReleasePreparation(changedFiles) {
  const hasArchivedFragments = changedFiles.some((f) => f.startsWith('.changes/archive/'));
  if (hasArchivedFragments) return true;

  const hasReleaseNotes = changedFiles.some((f) => f.startsWith('docs/release-notes/'));
  if (!hasReleaseNotes) return false;

  const releasable = changedFiles.filter(isReleasablePath);
  const touchesAppSource = changedFiles.some((f) => APP_SOURCE_RE.test(f));
  if (touchesAppSource) return false;

  return releasable.every((f) => RELEASE_MANIFEST_RE.test(f));
}

function isReleasablePath(filePath) {
  if (!REQUIRED_PATH_RE.test(filePath)) return false;
  if (EXEMPT_DOC_RE.test(filePath)) return false;
  return true;
}

function parseScalar(raw) {
  const val = raw.trim();
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null' || val === '~') return null;
  if (/^\d+$/.test(val)) return Number(val);
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    return val.slice(1, -1);
  }
  return val;
}

function parseFrontmatter(content) {
  const normalized = content.replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!match) {
    return { error: 'missing or malformed YAML frontmatter block (must start and end with ---)' };
  }

  const fields = {};
  for (const line of match[1].split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) {
      return { error: `invalid frontmatter line: "${trimmed}"` };
    }
    const key = trimmed.slice(0, colon).trim();
    const rawVal = trimmed.slice(colon + 1);
    fields[key] = parseScalar(rawVal);
  }

  return { fields, body: match[2].trim() };
}

function validateFragment(filename, content) {
  const problems = [];
  if (!FILENAME_RE.test(filename)) {
    problems.push(`filename must be lowercase kebab-case ending in .md (got "${filename}")`);
  }

  const parsed = parseFrontmatter(content);
  if (parsed.error) {
    problems.push(parsed.error);
    return problems;
  }

  const { fields, body } = parsed;
  const required = ['group', 'component', 'type', 'bump', 'issue', 'pr', 'breaking'];
  for (const key of required) {
    if (!(key in fields)) {
      problems.push(`missing required frontmatter field "${key}"`);
    }
  }

  if ('group' in fields) {
    if (typeof fields.group !== 'string' || !IDENTIFIER_RE.test(fields.group)) {
      problems.push(`"group" must be "core", "cli", "mcp", or a lowercase participant name (got ${JSON.stringify(fields.group)})`);
    }
  }

  if ('component' in fields) {
    if (typeof fields.component !== 'string' || !IDENTIFIER_RE.test(fields.component)) {
      problems.push(`"component" must be a lowercase kebab-case identifier (got ${JSON.stringify(fields.component)})`);
    } else if (FORBIDDEN_COMPONENTS.has(fields.component)) {
      problems.push(
        `component "${fields.component}" is an internal pseudo-component; release notes are strictly for BrudOS Builders (internal updates belong in PR descriptions, not release notes)`,
      );
    }
  }

  if ('type' in fields && !ALLOWED_TYPES.has(fields.type)) {
    problems.push(`"type" must be one of ${[...ALLOWED_TYPES].join(', ')} (got ${JSON.stringify(fields.type)})`);
  }

  if ('bump' in fields && !ALLOWED_BUMPS.has(fields.bump)) {
    problems.push(`"bump" must be one of ${[...ALLOWED_BUMPS].join(', ')} (got ${JSON.stringify(fields.bump)})`);
  }

  if ('issue' in fields) {
    const validIssue = fields.issue === null || (Number.isInteger(fields.issue) && fields.issue >= 0);
    if (!validIssue) {
      problems.push(`"issue" must be a non-negative integer or null (got ${JSON.stringify(fields.issue)})`);
    }
  }

  if ('pr' in fields) {
    if (!Number.isInteger(fields.pr) || fields.pr < 0) {
      problems.push(`"pr" must be a non-negative integer (got ${JSON.stringify(fields.pr)})`);
    }
  }

  if ('breaking' in fields && typeof fields.breaking !== 'boolean') {
    problems.push(`"breaking" must be a boolean true or false (got ${JSON.stringify(fields.breaking)})`);
  }

  if (!body) {
    problems.push('fragment body is empty; add a concise past-tense summary');
  } else {
    const headingRe = /^###\s+(Changelog|Migration)\s*$/gm;
    const headings = [];
    let hMatch;
    while ((hMatch = headingRe.exec(body)) !== null) {
      headings.push({
        name: hMatch[1],
        headingStart: hMatch.index,
        contentStart: hMatch.index + hMatch[0].length,
      });
    }

    const firstHeadingIdx = headings.length > 0 ? headings[0].headingStart : body.length;
    const summaryText = body.slice(0, firstHeadingIdx).trim();
    if (summaryText.length < 10) {
      problems.push('fragment summary is too short; write a clear past-tense user-facing description before any heading');
    }

    const migrationPos = headings.findIndex((h) => h.name === 'Migration');
    if (fields.breaking === true) {
      if (migrationPos < 0) {
        problems.push('breaking: true requires a "### Migration" section in the fragment body');
      } else {
        const migStart = headings[migrationPos].contentStart;
        const migEnd = migrationPos + 1 < headings.length ? headings[migrationPos + 1].headingStart : body.length;
        const migrationBody = body.slice(migStart, migEnd).trim();
        if (migrationBody.length < 5) {
          problems.push('"### Migration" section must contain upgrade instructions');
        }
      }
    }
  }

  if (PLACEHOLDER_RE.test(content)) {
    problems.push('fragment contains placeholder text (TODO/TBD/FIXME or <...>)');
  }
  for (const [re, reason] of LEAK_PATTERNS) {
    if (re.test(content)) {
      problems.push(`fragment ${reason}`);
    }
  }

  return problems;
}

function main() {
  const argv = process.argv.slice(2);
  const baseRef = resolveBaseRef(parseFlagArg(argv, '--base'));
  const headRef = parseFlagArg(argv, '--head') ?? 'HEAD';
  const changedFiles = collectChangedFiles(baseRef, headRef);
  const releasePrep = isReleasePreparation(changedFiles);
  const requiresFragment = !releasePrep && changedFiles.some(isReleasablePath);

  const unreleasedFiles = existsSync(UNRELEASED_DIR)
    ? readdirSync(UNRELEASED_DIR).filter((f) => f.endsWith('.md')).sort()
    : [];

  const changedFragments = changedFiles
    .filter((f) => f.startsWith('.changes/unreleased/') && f.endsWith('.md'))
    .map((f) => f.slice('.changes/unreleased/'.length));

  const failures = [];

  if (requiresFragment && changedFragments.length === 0 && unreleasedFiles.length === 0) {
    failures.push({
      file: '.changes/unreleased/',
      problems: [
        'PR modifies published artifacts (packages/ or crates/) without a Change Fragment.',
        'Create a fragment under .changes/unreleased/ using .changes/template.md (see docs/standards/release-management.md).',
      ],
    });
  } else if (requiresFragment && changedFragments.length === 0) {
    failures.push({
      file: '.changes/unreleased/',
      problems: [
        'PR modifies published artifacts (packages/ or crates/) without adding a Change Fragment in this branch.',
      ],
    });
  }

  for (const file of unreleasedFiles) {
    const fullPath = join(UNRELEASED_DIR, file);
    const content = readFileSync(fullPath, 'utf8');
    const problems = validateFragment(file, content);
    if (problems.length > 0) {
      failures.push({ file: `.changes/unreleased/${file}`, problems });
    }
  }

  // Atomic Code & Docs Invariant: PRs modifying packages/<name>/src/ with Added, Changed, or breaking: true
  // must update documentation under packages/<name>/docs/ or docs-next/ in the same PR.
  if (requiresFragment && changedFragments.length > 0) {
    const touchedPackageDirs = new Set();
    for (const f of changedFiles) {
      const partMatch = /^(packages\/participants\/[^/]+)\/src\//.exec(f);
      if (partMatch) {
        touchedPackageDirs.add(partMatch[1]);
        continue;
      }
      const pkgMatch = /^(packages\/[^/]+)\/src\//.exec(f);
      if (pkgMatch && pkgMatch[1] !== 'packages/participants') {
        touchedPackageDirs.add(pkgMatch[1]);
      }
    }

    if (touchedPackageDirs.size > 0) {
      const hasDocsNextUpdate = changedFiles.some((f) => f.startsWith('docs-next/'));
      const docRequiredFragments = [];
      for (const file of changedFragments) {
        const fullPath = join(UNRELEASED_DIR, file);
        if (!existsSync(fullPath)) continue;
        const parsed = parseFrontmatter(readFileSync(fullPath, 'utf8'));
        if (parsed.error) continue;
        const { type, breaking } = parsed.fields;
        if (type === 'Added' || type === 'Changed' || breaking === true) {
          docRequiredFragments.push({ file, type, breaking });
        }
      }

      if (docRequiredFragments.length > 0) {
        for (const pkgDir of touchedPackageDirs) {
          const hasPkgDocsUpdate = changedFiles.some((f) => f.startsWith(`${pkgDir}/docs/`));
          if (!hasPkgDocsUpdate && !hasDocsNextUpdate) {
            const fragSummary = docRequiredFragments
              .map((d) => `${d.file} (type: ${d.type}, breaking: ${d.breaking})`)
              .join(', ');
            failures.push({
              file: `${pkgDir}/docs/`,
              problems: [
                `Atomic Code & Docs Invariant: PR modifies ${pkgDir}/src/ with feature/behavior/breaking fragment(s) [${fragSummary}], but no documentation was updated under ${pkgDir}/docs/ or docs-next/.`,
                `Update ${pkgDir}/docs/ and run \`npm run docs:sync\` in this same PR (pure bug fixes with type: Fixed are exempt).`,
              ],
            });
          }
        }
      }
    }
  }

  if (failures.length > 0) {
    console.error('Change fragment check failed:');
    for (const { file, problems } of failures) {
      console.error(`  ${file}:`);
      for (const p of problems) {
        console.error(`    - ${p}`);
      }
    }
    process.exit(1);
  }

  if (releasePrep) {
    console.log('Release preparation update: archiving fragments to .changes/archive/. No new fragment required.');
  } else if (!requiresFragment && unreleasedFiles.length === 0) {
    console.log('Internal developer / tooling update: no user-facing release fragment required.');
  } else {
    console.log(`Change fragments: ok (${unreleasedFiles.length} unreleased fragment(s) validated)`);
  }
}

main();
