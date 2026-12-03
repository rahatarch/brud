import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';

export const requiredPages = [
  'README.md',
  'install.md',
  'usage.md',
  'reference.md',
  'config-and-security.md',
  'troubleshooting.md',
  'limits.md',
  'for-agents.md',
];

function isInsideTarget(rootDir, candidate) {
  const rel = relative(rootDir, candidate);
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep);
}

/**
 * Reads and validates the docs-sync packages map.
 * Rejects adopted packages without a `packages` entry or targets outside `docs-next/`.
 */
export function loadMap(mapPath) {
  const raw = JSON.parse(readFileSync(mapPath, 'utf8'));
  const adopted = Array.isArray(raw?.adopted) ? raw.adopted : [];
  const packages = raw?.packages && typeof raw.packages === 'object' && !Array.isArray(raw.packages)
    ? raw.packages
    : null;
  if (!packages) {
    throw new Error('packages map must be an object');
  }
  for (const name of adopted) {
    if (!Object.hasOwn(packages, name)) {
      throw new Error(`adopted package "${name}" has no entry in packages`);
    }
  }
  for (const [name, entry] of Object.entries(packages)) {
    if (!entry || typeof entry.source !== 'string' || typeof entry.target !== 'string') {
      throw new Error(`package "${name}" must define string source and target paths`);
    }
    const normalized = posix.normalize(entry.target.replace(/\\/g, '/'));
    if (!normalized.startsWith('docs-next/') || normalized === 'docs-next/' || normalized.includes('..')) {
      throw new Error(`package "${name}" target "${entry.target}" must be inside docs-next/`);
    }
  }
  return { adopted, packages };
}

/**
 * Checks that all required documentation pages exist in `sourceDir`.
 * Returns a list of missing or invalid page descriptions.
 */
export function checkPages(sourceDir) {
  const missing = [];
  for (const page of requiredPages) {
    const file = join(sourceDir, page);
    if (!existsSync(file)) {
      missing.push(page);
      continue;
    }
    const firstLine = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .find((line) => line.trim() !== '');
    if (!firstLine) {
      missing.push(page);
      continue;
    }
    const trimmed = firstLine.trim();
    if (trimmed.startsWith('Not applicable:')) {
      const reason = trimmed.slice('Not applicable:'.length).trim();
      if (!reason) {
        missing.push(`${page} (missing reason after "Not applicable:")`);
      }
    }
  }
  return missing;
}

function listRelativeFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listRelativeFiles(full, base));
    } else if (entry.isFile()) {
      files.push(relative(base, full));
    }
  }
  return files;
}

function pruneEmptyDirs(dir, rootDir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    pruneEmptyDirs(full, rootDir);
    if (isInsideTarget(rootDir, full) && readdirSync(full).length === 0) {
      rmSync(full, { recursive: true, force: true });
    }
  }
}

/**
 * Mirrors `sourceDir` into `targetDir` by copying all files and deleting
 * extra files inside `targetDir` that are absent from `sourceDir`.
 */
export function mirror(sourceDir, targetDir) {
  const absSource = resolve(sourceDir);
  const absTarget = resolve(targetDir);
  if (!existsSync(absSource) || !statSync(absSource).isDirectory()) {
    throw new Error(`source directory does not exist: ${sourceDir}`);
  }
  mkdirSync(absTarget, { recursive: true });

  const sourceFiles = new Set(listRelativeFiles(absSource));
  for (const rel of listRelativeFiles(absTarget)) {
    if (!sourceFiles.has(rel)) {
      const victim = resolve(absTarget, rel);
      if (isInsideTarget(absTarget, victim)) {
        rmSync(victim, { force: true });
      }
    }
  }
  pruneEmptyDirs(absTarget, absTarget);

  for (const rel of sourceFiles) {
    const dest = resolve(absTarget, rel);
    if (!isInsideTarget(absTarget, dest)) {
      throw new Error(`refusing to write outside target directory: ${dest}`);
    }
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(absSource, rel), dest);
  }
}
