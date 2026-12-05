#!/usr/bin/env node
// Interactive and flag-driven helper to author Change Fragments under .changes/unreleased/.
// Usage: node scripts/create-change.mjs [options]

import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const UNRELEASED_DIR = join(REPO_ROOT, '.changes', 'unreleased');
const PARTICIPANTS_DIR = join(REPO_ROOT, 'packages', 'participants');

const ALLOWED_TYPES = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security'];
const ALLOWED_BUMPS = ['patch', 'minor', 'major'];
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

const GROUP_COMPONENTS = {
  core: ['kernel', 'sdk', 'daemon', 'protocol', 'rust-sdk', 'brud-daemon-client'],
  cli: ['cli'],
  mcp: ['mcp'],
};

function discoverParticipants() {
  if (!existsSync(PARTICIPANTS_DIR)) return [];
  return readdirSync(PARTICIPANTS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function printHelp() {
  console.log(`Usage: npm run change -- [options]

Create a Builder-facing Change Fragment under .changes/unreleased/.
Internal developer/tooling updates (scripts, ci, docs) do not use fragments.

Options:
  --group <name>        Release group (core, cli, mcp, or participant name)
  --component <name>    Published package or crate name (e.g. kernel, sdk, cli, mcp)
  --type <category>     Added | Changed | Deprecated | Removed | Fixed | Security
  --bump <level>        patch | minor | major
  --issue <number>      GitHub Issue number (default: 0)
  --pr <number>         GitHub Pull Request number (default: 0)
  --breaking [bool]     Mark as breaking change (true/false)
  --migration <text>    Migration instructions (implies --breaking true)
  --desc <text>         Past-tense, user-facing description for Builders (Release Notes)
  --changelog <text>    Optional technical changelog for CHANGELOG.md (reuses --desc if omitted)
  --empty               Create a skeleton fragment non-interactively
  -h, --help            Show this help message`);
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--empty') {
      opts.empty = true;
    } else if (arg === '--breaking') {
      const next = argv[i + 1];
      if (next === 'true' || next === 'false') {
        opts.breaking = next === 'true';
        i++;
      } else {
        opts.breaking = true;
      }
    } else if (arg.startsWith('--') && i + 1 < argv.length) {
      const key = arg.slice(2);
      opts[key] = argv[++i];
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return opts;
}

function todayStamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function toSlug(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'change';
}

function validateComponent(component) {
  if (!component || !IDENTIFIER_RE.test(component)) {
    return `"${component}" must be a lowercase kebab-case identifier`;
  }
  if (FORBIDDEN_COMPONENTS.has(component)) {
    return `"${component}" is an internal pseudo-component; release notes are strictly for BrudOS Builders`;
  }
  return null;
}

function parseNonNegInt(raw, label) {
  if (raw === undefined || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`${label} must be a non-negative integer (got "${raw}")`);
  }
  return n;
}

function uniqueFragmentPath(component, desc) {
  const baseSlug = `${todayStamp()}-${component}-${toSlug(desc)}`;
  let candidate = join(UNRELEASED_DIR, `${baseSlug}.md`);
  let n = 2;
  while (existsSync(candidate)) {
    candidate = join(UNRELEASED_DIR, `${baseSlug}-${n}.md`);
    n++;
  }
  return candidate;
}

async function promptLoop(rl, question, validateFn) {
  for (;;) {
    const answer = (await rl.question(question)).trim();
    const err = validateFn(answer);
    if (!err) return answer;
    console.error(`  Invalid input: ${err}`);
  }
}

async function gatherInteractive(opts, allowedGroups) {
  const rl = createInterface({ input, output });
  try {
    const group = opts.group ?? await promptLoop(
      rl,
      `Release group (${allowedGroups.join(' | ')}): `,
      (v) => (allowedGroups.includes(v) ? null : `choose one of: ${allowedGroups.join(', ')}`),
    );

    const suggested = GROUP_COMPONENTS[group] ?? [group];
    const component = opts.component ?? ((await promptLoop(
      rl,
      `Component [${suggested.join(', ')}]: `,
      (v) => validateComponent(v || suggested[0]),
    )) || suggested[0]);

    const type = opts.type ?? await promptLoop(
      rl,
      `Change type (${ALLOWED_TYPES.join(' | ')}): `,
      (v) => (ALLOWED_TYPES.includes(v) ? null : `choose one of: ${ALLOWED_TYPES.join(', ')}`),
    );

    const bump = opts.bump ?? await promptLoop(
      rl,
      `Semver bump (${ALLOWED_BUMPS.join(' | ')}): `,
      (v) => (ALLOWED_BUMPS.includes(v) ? null : `choose one of: ${ALLOWED_BUMPS.join(', ')}`),
    );

    const issue = opts.issue !== undefined
      ? parseNonNegInt(opts.issue, 'issue')
      : parseNonNegInt(await promptLoop(rl, 'GitHub Issue number (default 0): ', (v) => {
          if (v === '') return null;
          return /^\d+$/.test(v) ? null : 'enter a non-negative integer';
        }), 'issue');

    const pr = opts.pr !== undefined
      ? parseNonNegInt(opts.pr, 'pr')
      : parseNonNegInt(await promptLoop(rl, 'GitHub PR number (default 0): ', (v) => {
          if (v === '') return null;
          return /^\d+$/.test(v) ? null : 'enter a non-negative integer';
        }), 'pr');

    let breaking = opts.breaking;
    if (breaking === undefined) {
      if (opts.migration) {
        breaking = true;
      } else {
        const ans = (await rl.question('Breaking change? (y/N): ')).trim().toLowerCase();
        breaking = ans === 'y' || ans === 'yes';
      }
    }

    let migration = opts.migration ?? '';
    if (breaking && !migration) {
      migration = await promptLoop(
        rl,
        'Migration instructions (required for breaking changes): ',
        (v) => (v.length >= 5 ? null : 'enter clear upgrade steps (at least 5 characters)'),
      );
    }

    const desc = opts.desc ?? await promptLoop(
      rl,
      'Release note summary (past-tense, user-facing for Builders): ',
      (v) => (v.length >= 10 ? null : 'enter at least 10 characters'),
    );

    const changelog = opts.changelog !== undefined
      ? opts.changelog.trim()
      : (await rl.question('Technical changelog (optional, for CHANGELOG.md; press Enter to reuse summary): ')).trim();

    return { group, component, type, bump, issue, pr, breaking, migration, desc, changelog };
  } finally {
    rl.close();
  }
}

function gatherFromFlags(opts, allowedGroups) {
  const group = opts.group ?? 'core';
  if (!allowedGroups.includes(group)) {
    throw new Error(`--group must be one of: ${allowedGroups.join(', ')} (got "${group}")`);
  }
  const suggested = GROUP_COMPONENTS[group] ?? [group];
  const component = opts.component ?? suggested[0];
  const compErr = validateComponent(component);
  if (compErr) throw new Error(compErr);

  const type = opts.type ?? 'Fixed';
  if (!ALLOWED_TYPES.includes(type)) {
    throw new Error(`--type must be one of: ${ALLOWED_TYPES.join(', ')} (got "${type}")`);
  }

  const bump = opts.bump ?? 'patch';
  if (!ALLOWED_BUMPS.includes(bump)) {
    throw new Error(`--bump must be one of: ${ALLOWED_BUMPS.join(', ')} (got "${bump}")`);
  }

  const issue = parseNonNegInt(opts.issue, 'issue');
  const pr = parseNonNegInt(opts.pr, 'pr');
  const breaking = Boolean(opts.breaking || opts.migration);
  const migration = opts.migration ?? (breaking ? 'Document required upgrade steps here.' : '');
  const desc = opts.desc ?? 'Describe the user-facing change in past tense.';
  const changelog = opts.changelog ? opts.changelog.trim() : '';

  if (!opts.empty && (!opts.desc || opts.desc.trim().length < 10)) {
    throw new Error('--desc must be at least 10 characters (or pass --empty)');
  }

  return { group, component, type, bump, issue, pr, breaking, migration, desc, changelog };
}

function renderFragment({ group, component, type, bump, issue, pr, breaking, migration, desc, changelog }) {
  const lines = [
    '---',
    `group: ${group}`,
    `component: ${component}`,
    `type: ${type}`,
    `bump: ${bump}`,
    `issue: ${issue}`,
    `pr: ${pr}`,
    `breaking: ${breaking}`,
    '---',
    '',
    desc.trim(),
  ];

  if (changelog && changelog.trim().length > 0) {
    lines.push('', '### Changelog', '', changelog.trim());
  }

  if (breaking) {
    lines.push('', '### Migration', '', migration.trim());
  }

  return `${lines.join('\n')}\n`;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const participants = discoverParticipants();
  const allowedGroups = ['core', 'cli', 'mcp', ...participants];

  const isNonInteractive = opts.empty || (
    opts.group && opts.component && opts.type && opts.bump && opts.desc
  );

  const data = isNonInteractive
    ? gatherFromFlags(opts, allowedGroups)
    : await gatherInteractive(opts, allowedGroups);

  mkdirSync(UNRELEASED_DIR, { recursive: true });
  const target = uniqueFragmentPath(data.component, data.desc);
  writeFileSync(target, renderFragment(data), 'utf8');
  console.log(`Created change fragment: ${target.slice(REPO_ROOT.length + 1)}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
