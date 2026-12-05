#!/usr/bin/env node
// Shared Change Fragment compiler, CHANGELOG updater, and archival utility.
// Zero external dependencies (Node.js standard library only).

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const CHANGE_ORDER = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security'];
const TITLE_BY_GROUP = { core: 'BrudOS', cli: 'Brud CLI', mcp: 'Brud MCP' };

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

function collapseWhitespace(text) {
  return text.trim().replace(/\s+/g, ' ');
}

function splitFragmentBody(body) {
  const headingRe = /^###\s+(Changelog|Migration)\s*$/gm;
  const sections = [];
  let match;
  while ((match = headingRe.exec(body)) !== null) {
    sections.push({
      name: match[1],
      headingStart: match.index,
      contentStart: match.index + match[0].length,
    });
  }

  const releaseEnd = sections.length > 0 ? sections[0].headingStart : body.length;
  const releaseNoteText = collapseWhitespace(body.slice(0, releaseEnd));

  let rawChangelog = '';
  let migrationText = '';
  for (let i = 0; i < sections.length; i++) {
    const end = i + 1 < sections.length ? sections[i + 1].headingStart : body.length;
    const content = collapseWhitespace(body.slice(sections[i].contentStart, end));
    if (sections[i].name === 'Changelog') {
      rawChangelog = content;
    } else if (sections[i].name === 'Migration') {
      migrationText = content;
    }
  }

  const changelogText = rawChangelog || releaseNoteText;
  return { releaseNoteText, changelogText, migrationText };
}

function parseFragmentFile(filePath, filename) {
  const normalized = readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!match) return null;

  const fields = {};
  for (const line of match[1].split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    fields[trimmed.slice(0, colon).trim()] = parseScalar(trimmed.slice(colon + 1));
  }

  const { releaseNoteText, changelogText, migrationText } = splitFragmentBody(match[2].trim());

  return {
    filename,
    filePath,
    ...fields,
    releaseNoteText,
    changelogText,
    migrationText,
    summary: releaseNoteText,
    migration: migrationText,
  };
}

/**
 * Scans `.changes/unreleased/*.md` and returns parsed fragments matching `group`.
 */
export function getUnreleasedFragments(group, root = DEFAULT_ROOT) {
  const unreleasedDir = join(root, '.changes', 'unreleased');
  if (!existsSync(unreleasedDir)) return [];

  const fragments = [];
  for (const name of readdirSync(unreleasedDir).filter((f) => f.endsWith('.md')).sort()) {
    const parsed = parseFragmentFile(join(unreleasedDir, name), name);
    if (parsed && parsed.group === group) {
      fragments.push(parsed);
    }
  }
  return fragments;
}

function ensureSentence(text) {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function formatPrSuffix(pr) {
  return Number.isInteger(pr) && pr > 0 ? ` (#${pr})` : '';
}

/**
 * Compiles unreleased Change Fragments for `group` into release notes markdown.
 * Returns `null` when no unreleased fragments exist for `group`.
 */
export function assembleNotes(group, version, title = TITLE_BY_GROUP[group] ?? group, options = {}) {
  const opts = typeof options === 'string' ? { root: options } : (options ?? {});
  const root = opts.root ?? DEFAULT_ROOT;
  const items = getUnreleasedFragments(group, root);
  if (items.length === 0) return null;

  const isMajor = items.some((f) => f.breaking === true || f.bump === 'major');
  const isMinor = !isMajor && items.some((f) => f.bump === 'minor');
  const bumpType = isMajor ? 'MAJOR' : isMinor ? 'MINOR' : 'PATCH';
  const customSummary = typeof opts.summary === 'string' ? opts.summary.trim() : '';
  const summaryLine = customSummary || `This release ships ${items.length} change${items.length === 1 ? '' : 's'} for ${title} ${version}.`;

  const lines = [
    `# ${title} ${version}`,
    '',
    `Bump type: ${bumpType}`,
    '',
    '## Summary',
    summaryLine,
  ];

  const breaking = items.filter((f) => f.breaking === true);
  if (breaking.length > 0) {
    lines.push('', '## Breaking changes');
    for (const f of breaking) {
      const mig = f.migrationText ? ` ${ensureSentence(f.migrationText)}` : '';
      lines.push(`- **${f.component}:** ${ensureSentence(f.releaseNoteText)}${mig}${formatPrSuffix(f.pr)}`);
    }
  }

  lines.push('', '## Changes');
  for (const kind of CHANGE_ORDER) {
    const groupItems = items.filter((f) => f.type === kind);
    if (groupItems.length === 0) continue;
    lines.push(`### ${kind}`);
    for (const f of groupItems) {
      lines.push(`- **${f.component}:** ${ensureSentence(f.releaseNoteText)}${formatPrSuffix(f.pr)}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Compiles `### Added` / `### Changed` / ... entries for `CHANGELOG.md` using each
 * fragment's `changelogText` (falling back to `releaseNoteText`).
 * Also accepts compiled release notes markdown for backwards compatibility.
 */
export function extractChangesSection(groupOrNotes, options = {}) {
  if (typeof groupOrNotes === 'string' && groupOrNotes.includes('## Changes')) {
    const idx = groupOrNotes.indexOf('## Changes');
    return groupOrNotes.slice(idx + '## Changes'.length).trim();
  }

  const opts = typeof options === 'string' ? { root: options } : (options ?? {});
  const root = opts.root ?? DEFAULT_ROOT;
  const items = getUnreleasedFragments(groupOrNotes, root);
  if (items.length === 0) return '';

  const lines = [];
  for (const kind of CHANGE_ORDER) {
    const groupItems = items.filter((f) => f.type === kind);
    if (groupItems.length === 0) continue;
    lines.push(`### ${kind}`);
    for (const f of groupItems) {
      lines.push(`- **${f.component}:** ${ensureSentence(f.changelogText)}${formatPrSuffix(f.pr)}`);
    }
  }
  return lines.join('\n');
}

/**
 * Moves consumed unreleased fragments for `group` to `.changes/archive/<tag>/`.
 * Leaves fragments belonging to other groups untouched.
 */
export function archiveFragments(group, tag, root = DEFAULT_ROOT) {
  const items = getUnreleasedFragments(group, root);
  if (items.length === 0) return [];

  const archiveDir = join(root, '.changes', 'archive', tag);
  mkdirSync(archiveDir, { recursive: true });

  const moved = [];
  for (const item of items) {
    const dest = join(archiveDir, item.filename);
    renameSync(item.filePath, dest);
    moved.push(dest);
  }
  return moved;
}

/**
 * Prepends a release section into `changelogPath` (creating it if missing).
 */
export function updateChangelog(changelogPath, version, date, changesText) {
  const entry = `## [${version}] - ${date}\n\n${changesText.trim()}\n`;
  if (!existsSync(changelogPath)) {
    writeFileSync(changelogPath, `# Changelog\n\n${entry}`, 'utf8');
    return;
  }

  const existing = readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n');
  if (/^#\s+Changelog\s*\n/i.test(existing)) {
    const updated = existing.replace(/^(#\s+Changelog\s*\n+)/i, `$1${entry}\n`);
    writeFileSync(changelogPath, updated, 'utf8');
  } else {
    writeFileSync(changelogPath, `${entry}\n${existing}`, 'utf8');
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const rawArgs = process.argv.slice(2);
  const positionals = [];
  let summary;
  let changelogMode = false;
  for (let i = 0; i < rawArgs.length; i++) {
    const a = rawArgs[i];
    if (a === '--summary') {
      summary = rawArgs[++i] ?? '';
    } else if (a.startsWith('--summary=')) {
      summary = a.slice('--summary='.length);
    } else if (a === '--changelog') {
      changelogMode = true;
    } else {
      positionals.push(a);
    }
  }
  const [group, version, customTitle] = positionals;
  if (!group || !version) {
    console.error('Usage: npm run release:notes -- <group> <version> [title] [--summary "<text>"] [--changelog]');
    process.exit(1);
  }
  if (changelogMode) {
    const changesText = extractChangesSection(group);
    if (!changesText) {
      console.log(`No unreleased fragments found for group "${group}".`);
      process.exit(0);
    }
    const today = new Date().toISOString().slice(0, 10);
    process.stdout.write(`## [${version}] - ${today}\n\n${changesText}\n`);
    process.exit(0);
  }
  const notes = assembleNotes(group, version, customTitle, { summary });
  if (notes === null) {
    console.log(`No unreleased fragments found for group "${group}".`);
    process.exit(0);
  }
  process.stdout.write(notes);
}
