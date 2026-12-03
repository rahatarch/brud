// Everything the MCP release scripts know about @brud/mcp and its release notes.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isValid } from './semver.mjs';

export const MCP_DIR = 'packages/mcp';
export const MCP_NAME = '@brud/mcp';
export const TAG_PREFIX = 'mcp-v';
export const tagFor = (version) => `${TAG_PREFIX}${version}`;
export const shouldPublish = ({ eventName, dryRun = true }) => eventName === 'push' || dryRun === false;

/**
 * Resolves the git ref to check out for a release-mcp run, or throws if a real publish has no tag.
 */
export function resolveCheckoutRef({ eventName, ref, sha, tag, dryRun = true }) {
  if (eventName === 'push') return ref;
  const cleanTag = typeof tag === 'string' ? tag.trim() : '';
  if (cleanTag) return `refs/tags/${cleanTag}`;
  if (dryRun === false) throw new Error('A real publish needs a tag.');
  return sha;
}
const DEP_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'];

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

export function loadMcp(root) {
  const file = join(root, MCP_DIR, 'package.json');
  if (!existsSync(file)) throw new Error(`the MCP package is missing: ${MCP_DIR}`);
  return { file, dir: MCP_DIR, json: readJson(file) };
}

/**
 * Cross-checks every place the @brud/mcp version lives and the fields npm needs.
 * Returns a list of problems; an empty list means the tree is ready.
 */
export function checkMcp(root, { version, tag } = {}) {
  const problems = [];
  const mcp = loadMcp(root);
  const j = mcp.json;
  const expected = version ?? j.version;
  const at = (msg) => problems.push(`${MCP_NAME}: ${msg}`);
  if (!isValid(expected)) return [`"${expected}" is not a valid version (x.y.z or x.y.z-pre.N)`];
  if (tag && tag !== tagFor(expected)) problems.push(`tag ${tag} does not match version ${expected} (expected ${tagFor(expected)})`);
  if (j.name !== MCP_NAME) at(`name is ${j.name}`);
  if (j.version !== expected) at(`version is ${j.version}, expected ${expected}`);
  if (j.private) at('is marked private');
  if (j.publishConfig?.access !== 'public') at('publishConfig.access must be "public"');
  if (!j.license) at('has no license');
  if (!j.repository) at('has no repository');
  if (!j.engines?.node) at('has no engines.node');
  if (j.bin?.['brud-mcp'] !== 'dist/cli.js') at('bin["brud-mcp"] must be "dist/cli.js"');
  for (const s of INSTALL_SCRIPTS) if (j.scripts?.[s]) at(`has an install-time script (${s})`);
  for (const f of ['README.md', 'LICENSE']) if (!existsSync(join(root, mcp.dir, f))) at(`${f} is missing`);
  for (const field of DEP_FIELDS) {
    for (const [dep, range] of Object.entries(j[field] ?? {})) {
      if (/^(file|workspace|link):/.test(String(range))) at(`${field}.${dep} is "${range}", which cannot be published`);
    }
  }
  const lockPath = join(root, 'package-lock.json');
  if (existsSync(lockPath)) {
    const entry = readJson(lockPath).packages?.[mcp.dir];
    if (!entry) problems.push(`package-lock.json has no entry for ${mcp.dir}`);
    else if (entry.version !== expected) problems.push(`package-lock.json ${mcp.dir} is ${entry.version}, expected ${expected}`);
  } else problems.push('package-lock.json is missing');
  return problems;
}

/**
 * Checks whether `@brud/mcp@<version>` already exists on npm (read-only).
 * Returns a problem message if it already exists or if the registry query fails unexpectedly.
 */
export function checkVersionNotOnNpm(version, runFn) {
  const r = runFn('npm', ['view', `${MCP_NAME}@${version}`, 'version', '--prefer-online'], { check: false });
  if (r.status === 0 && r.stdout.trim() === version) {
    return [`${MCP_NAME}@${version} already exists on npm; bump the version before releasing`];
  }
  if (/E404|404/.test(`${r.stdout}${r.stderr}`)) return [];
  return [`could not check npm for ${MCP_NAME}@${version}: ${r.stderr || r.stdout}`.trim()];
}

const FORBIDDEN = [
  [/\.test\.[cm]?[jt]s$/, 'a test file'],
  [/\.map$/, 'a source map'],
  [/(^|\/)\.env/, 'an env file'],
  [/\.internal_docs/, 'the internal ledger'],
  [/(^|\/)node_modules\//, 'node_modules'],
  [/(^|\/)\.git(\/|$)/, 'git data'],
  [/(^|\/)src\//, 'TypeScript sources'],
];
const REQUIRED = ['package.json', 'README.md', 'LICENSE', 'dist/cli.js', 'dist/index.js'];

/** Validates the file list inside a packed @brud/mcp tarball. */
export function checkTarballFiles(files) {
  const problems = [];
  const has = (p) => files.includes(`package/${p}`);
  for (const r of REQUIRED) if (!has(r)) problems.push(`${MCP_NAME}: ${r} is missing from the tarball`);
  for (const f of files) {
    for (const [re, what] of FORBIDDEN) {
      if (re.test(f)) problems.push(`${MCP_NAME}: tarball contains ${what} (${f})`);
    }
  }
  return problems;
}

// ---- release notes: docs/release-notes/mcp-v<version>.md (optional) ---------------------------

export const notesPath = (root, version) => join(root, 'docs', 'release-notes', `${tagFor(version)}.md`);
const PLACEHOLDERS = [
  /<(component|version|sha|pr|change|what changed[^>]*|two to four sentences\.?)>/i,
  /\bTODO\b|\bTBD\b|\bFIXME\b|lorem ipsum/i,
];
const LEAKS = [
  [/\.internal_docs/, 'mentions the internal ledger'],
  [/(^|[\s(`"'])\/(home|media|Users|mnt|sessions|tmp)\//, 'contains a machine-specific path'],
  [/\bnpm_[A-Za-z0-9]{20,}/, 'looks like it contains an npm token'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/, 'looks like it contains a GitHub token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'contains a private key'],
];
const GENERATED = ['Packages', 'Verification'];
export const MAX_BODY = 120_000;
export const headings = (text) => [...text.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1].trim());

export function readNotes(root, version) {
  const file = notesPath(root, version);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

export function checkNotes(text, version, { first = false } = {}) {
  const problems = [];
  const lines = text.split('\n');
  if (lines[0].trim() !== `# Brud MCP ${version}`) problems.push(`the first line must be "# Brud MCP ${version}"`);
  const found = headings(text);
  const i = lines.findIndex((l) => /^##\s+Summary\s*$/.test(l));
  let summary = null;
  if (i >= 0) {
    const rest = lines.slice(i + 1);
    const end = rest.findIndex((l) => /^##\s/.test(l));
    summary = (end < 0 ? rest : rest.slice(0, end)).join('\n').trim();
  }
  if (summary === null) problems.push('missing "## Summary"');
  else if (summary.length < 20) problems.push('"## Summary" is too short to be useful');
  if (!first && !found.includes('Changes') && !found.includes('Breaking changes')) problems.push('add "## Changes" (or "## Breaking changes")');
  for (const name of GENERATED) if (found.includes(name)) problems.push(`remove "## ${name}": the pipeline generates it`);
  for (const re of PLACEHOLDERS) { const m = re.exec(text); if (m) problems.push(`leftover placeholder: ${m[0]}`); }
  for (const [re, why] of LEAKS) if (re.test(text)) problems.push(`the notes ${why}`);
  if (text.length > MAX_BODY) problems.push('the notes are too long for a GitHub release');
  return problems;
}

export function buildBody({ notes, pkg, nodeRange, commit, tag, runUrl, repo, previousTag }) {
  const body = (notes ?? `# Brud MCP ${pkg.version}\n\n## Summary\nRelease ${pkg.name}@${pkg.version}.\n`).trim();
  const lines = [
    body,
    '',
    '## Packages',
    '',
    '| Package | Version | Integrity (sha512) |',
    '|:--|:--|:--|',
    `| \`${pkg.name}\` | \`${pkg.version}\` | \`${pkg.integrity.slice(0, 22)}...\` |`,
    '',
    `Install: \`npm install ${pkg.name}@${pkg.version}\``,
    nodeRange ? `Requires Node.js ${nodeRange}.` : '',
    '',
    '## Verification',
    '',
    `- Release commit: \`${commit}\``,
    runUrl ? `- Workflow run: ${runUrl}` : '',
    '- Checksums: `sha256sum -c SHA256SUMS`',
    `- Build provenance: \`gh attestation verify <tarball> --repo ${repo}\`.`,
    previousTag ? `- Full Changelog: https://github.com/${repo}/compare/${previousTag}...${tag}` : '',
  ];
  return `${lines.filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')}\n`;
}
