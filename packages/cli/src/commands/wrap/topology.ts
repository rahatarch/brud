import { isAbsolute, relative, resolve } from 'node:path';
import { WrapCompileError, type FormatFamily, type WrapDiagnostic } from './types.js';

/** Per-family adapter suffix; epsilon in RFC-0001 §2.2. Total and injective over the recognized families. */
const ADAPTER_SUFFIX: Readonly<Record<string, { readonly family: FormatFamily; readonly suffix: string }>> = {
  '.ts': { family: 'typescript', suffix: '.participant.ts' },
  '.js': { family: 'javascript', suffix: '.participant.js' },
  '.mjs': { family: 'esm', suffix: '.participant.mjs' },
  '.cjs': { family: 'commonjs', suffix: '.participant.cjs' },
};

/** Options that alter collision detection. */
export interface TopologyOptions {
  /** Treat the host volume as case-insensitive, so paths that differ only in case collide. */
  readonly caseInsensitive?: boolean;
}

/** One source unit and the adapter path it mirrors to. */
export interface MirroredUnit {
  readonly sourcePath: string;
  readonly artifactPath: string;
  readonly formatFamily: FormatFamily;
}

/** The complete, collision-free topology of a unit set. */
export interface TopologyPlan {
  readonly units: readonly MirroredUnit[];
}

interface ParsedPath {
  readonly directory: string;
  readonly stem: string;
  readonly extension: string;
}

function escape(paths: readonly string[], message: string): WrapCompileError {
  return new WrapCompileError('WRAP_PATH_ESCAPE', message, paths);
}

/** Normalizes a unit path to the RFC's `/`-separated relative form, refusing any escape. */
function normalizeUnitPath(input: string): string {
  if (input.trim() === '') {
    throw escape([input], 'unit path is empty');
  }

  if (input.includes('\0')) {
    throw escape([input], 'unit path contains a NUL byte');
  }

  const slashed = input.replace(/\\/gu, '/');

  if (slashed.startsWith('/') || /^[A-Za-z]:\//u.test(slashed)) {
    throw escape([input], `unit path must be relative to the host root: "${input}"`);
  }

  const segments = slashed.split('/');

  if (segments.includes('..')) {
    throw escape([input], `unit path escapes the host root: "${input}"`);
  }

  if (slashed.endsWith('/')) {
    throw escape([input], `unit path names a directory, not a file: "${input}"`);
  }

  const cleaned = segments.filter((segment) => segment !== '' && segment !== '.');

  if (cleaned.length === 0) {
    throw escape([input], 'unit path resolves to no file');
  }

  return cleaned.join('/');
}

function parseUnitPath(normalized: string): ParsedPath {
  const segments = normalized.split('/');
  const file = segments[segments.length - 1];
  const dot = file.lastIndexOf('.');
  const hasExtension = dot > 0;

  return {
    directory: segments.slice(0, -1).join('/'),
    stem: hasExtension ? file.slice(0, dot) : file,
    extension: hasExtension ? file.slice(dot) : '',
  };
}

function adapterFor(extension: string): { readonly family: FormatFamily; readonly suffix: string } {
  const entry = Object.hasOwn(ADAPTER_SUFFIX, extension) ? ADAPTER_SUFFIX[extension] : undefined;

  if (entry === undefined) {
    throw new WrapCompileError('WRAP_UNSUPPORTED_FORMAT', `no adapter extension for "${extension || '(none)'}"`, []);
  }

  return entry;
}

function joinPath(directory: string, file: string): string {
  return directory === '' ? file : `${directory}/${file}`;
}

/** Mirrors one normalized unit path to its adapter path (RFC-0001 §2.2, `mu`). */
function mirrorNormalized(normalized: string): MirroredUnit {
  const parsed = parseUnitPath(normalized);
  const adapter = adapterFor(parsed.extension);

  return {
    sourcePath: normalized,
    artifactPath: joinPath(parsed.directory, `${parsed.stem}${adapter.suffix}`),
    formatFamily: adapter.family,
  };
}

/** Maps a relative source unit path to its mirrored adapter path under the same directory. */
export function mirrorPath(unitPath: string): MirroredUnit {
  return mirrorNormalized(normalizeUnitPath(unitPath));
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);

    if (group === undefined) {
      groups.set(key, [item]);
    } else {
      group.push(item);
    }
  }

  return groups;
}

function collisionsFor(units: readonly MirroredUnit[], options: TopologyOptions): WrapDiagnostic[] {
  const diagnostics: WrapDiagnostic[] = [];
  const byStem = groupBy(units, (unit) => {
    const parsed = parseUnitPath(unit.sourcePath);

    return `${parsed.directory}\u0000${parsed.stem}`;
  });

  for (const group of byStem.values()) {
    if (group.length > 1) {
      const paths = group.map((unit) => unit.sourcePath).sort();

      diagnostics.push({
        code: 'WRAP_COLLISION_STEM',
        message: `units share a stem and would mirror to one identity: ${paths.join(', ')}`,
        paths,
      });
    }
  }

  if (options.caseInsensitive === true) {
    const byFolded = groupBy(units, (unit) => unit.sourcePath.toLowerCase());

    for (const group of byFolded.values()) {
      const paths = [...new Set(group.map((unit) => unit.sourcePath))];

      if (paths.length > 1) {
        diagnostics.push({
          code: 'WRAP_COLLISION_CASE',
          message: `units collide on a case-insensitive volume: ${paths.join(', ')}`,
          paths: paths.sort(),
        });
      }
    }
  }

  return diagnostics;
}

/** Reports every stem and case collision in a unit set without throwing. */
export function findCollisions(unitPaths: readonly string[], options: TopologyOptions = {}): WrapDiagnostic[] {
  const units = unitPaths.map((path) => mirrorPath(path));

  return collisionsFor(units, options);
}

/**
 * Maps a unit set through `mu`, refusing stem and case collisions.
 * The returned units are sorted by source path so emission order is canonical.
 */
export function planTopology(unitPaths: readonly string[], options: TopologyOptions = {}): TopologyPlan {
  const units = unitPaths.map((path) => mirrorPath(path));
  const collisions = collisionsFor(units, options);

  if (collisions.length > 0) {
    const first = collisions[0];

    throw new WrapCompileError(first.code, first.message, first.paths);
  }

  return {
    units: [...units].sort((left, right) =>
      left.sourcePath < right.sourcePath ? -1 : left.sourcePath > right.sourcePath ? 1 : 0,
    ),
  };
}

/**
 * Resolves an adapter's relative path inside the output root, refusing any write
 * that would land outside it.
 */
export function resolveArtifactPath(outputRoot: string, artifactPath: string): string {
  const root = resolve(outputRoot);
  const segments = artifactPath.replace(/\\/gu, '/').split('/').filter((segment) => segment !== '' && segment !== '.');

  if (artifactPath.includes('\0') || artifactPath.startsWith('/') || /^[A-Za-z]:\//u.test(artifactPath) || segments.includes('..')) {
    throw escape([artifactPath], `artifact path escapes the output root: "${artifactPath}"`);
  }

  const target = resolve(root, ...segments);
  const inside = relative(root, target);

  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
    throw escape([artifactPath], `artifact path escapes the output root: "${artifactPath}"`);
  }

  return target;
}
