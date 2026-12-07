import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { mirrorPath } from './topology.js';
import type { FormatFamily, UnitSource } from './types.js';

/** File extensions the compiler recognizes as host source units. */
const SOURCE_EXTENSIONS = new Set(['.ts', '.js', '.mjs', '.cjs']);

/** Directories that never hold callable units: dependencies, generated output, and test scaffolding. */
const SKIPPED_DIRECTORIES = new Set([
  'node_modules', '.git', '.participants', 'brudos',
  '__mocks__', '__tests__', 'migrations', 'playwright', 'e2e', 'page-models', 'fixtures', 'stories',
]);

/** Suffixes that mark a test or spec unit, which the compiler never wraps. */
const SKIPPED_SUFFIXES = ['.test.ts', '.test.js', '.test.mjs', '.test.cjs', '.spec.ts', '.spec.js', '.spec.mjs', '.spec.cjs'];

/** Filename prefixes that mark a test harness file, e.g. `test-utils.ts`. */
const SKIPPED_PREFIXES = ['test-', 'spec-'];

/** Declaration files carry types only and are not callable units. */
const DECLARATION_SUFFIX = '.d.ts';

/** Options for source discovery. */
export interface DiscoverOptions {
  /** Directory names to skip in addition to the defaults (for example the output directory). */
  readonly skipDirectories?: readonly string[];
}

function isTestOrSpec(name: string): boolean {
  return SKIPPED_SUFFIXES.some((suffix) => name.endsWith(suffix)) || SKIPPED_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function toRelative(root: string, absolute: string): string {
  return relative(root, absolute).split(sep).join('/');
}

/**
 * Recursively lists source units under `root`, skipping test, spec, and
 * declaration files and the dependency and output directories. Results are
 * sorted by relative path so discovery order is canonical.
 */
export function discoverSources(root: string, options: DiscoverOptions = {}): UnitSource[] {
  const skipped = new Set([...SKIPPED_DIRECTORIES, ...(options.skipDirectories ?? [])].map((name) => name.replace(/[\\/]+$/u, '')));
  const found: string[] = [];

  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skipped.has(entry.name)) {
          walk(join(directory, entry.name));
        }

        continue;
      }

      if (!entry.isFile() || !SOURCE_EXTENSIONS.has(extname(entry.name))) {
        continue;
      }

      if (entry.name.endsWith(DECLARATION_SUFFIX) || isTestOrSpec(entry.name)) {
        continue;
      }

      found.push(toRelative(root, join(directory, entry.name)));
    }
  };

  if (!statSync(root).isDirectory()) {
    throw new Error(`wrap target is not a directory: ${root}`);
  }

  walk(root);

  return found
    .sort()
    .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8'), formatFamily: familyOf(path) }));
}

/** The native format family a unit path belongs to. */
function familyOf(path: string): FormatFamily {
  return mirrorPath(path).formatFamily;
}
