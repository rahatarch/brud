import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flagText, type ParsedArgs } from '../../core/args.js';
import type { Io } from '../../core/io.js';
import { printData, type Style } from '../../core/report.js';
import { graphCachePath } from '../wrap/graphifyBridge.js';

/** One matching symbol with where it lives. */
export interface SearchMatch {
  readonly label: string;
  readonly file: string | undefined;
}

/** The result of a search: matches, plus whether a graph backed them. */
export interface SearchResult {
  readonly matches: readonly SearchMatch[];
  readonly available: boolean;
}

const DEFAULT_LIMIT = 5;

/** Splits a query into lower-case terms, dropping empties. */
function terms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[\s._-]+/u)
    .filter((term) => term.length > 0);
}

/** Runs a command and returns its stdout, or `undefined` when it fails. */
export function runGraphify(args: readonly string[]): string | undefined {
  const result = spawnSync('graphify', [...args], { encoding: 'utf8', stdio: 'ignore' });

  return result.status === 0 && typeof result.stdout === 'string' ? result.stdout : undefined;
}

/**
 * Parses `graphify query` output into matches. The query answer names nodes as
 * `label` or `file:line`; this keeps the labels that contain a query term.
 */
function matchesFromQuery(text: string, wanted: readonly string[], limit: number): SearchMatch[] {
  const found: SearchMatch[] = [];
  const seen = new Set<string>();

  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\s*[-*\d.]+\s*/u, '').trim();

    if (line === '') {
      continue;
    }

    const label = line.split(/\s+/u)[0];

    if (label === undefined || seen.has(label)) {
      continue;
    }

    const lower = label.toLowerCase();

    if (wanted.some((term) => lower.includes(term))) {
      seen.add(label);
      found.push({ label, file: undefined });
    }

    if (found.length >= limit) {
      break;
    }
  }

  return found;
}

/** Reads the curation manifest the run writes, for the grep fallback. */
interface ManifestOperation {
  readonly label?: unknown;
  readonly name?: unknown;
  readonly path?: unknown;
}

function matchesFromManifest(target: string, wanted: readonly string[], limit: number): SearchMatch[] {
  const manifestPath = join(target, 'brud-curate.json');

  if (!existsSync(manifestPath)) {
    return [];
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown;
  } catch {
    return [];
  }

  const operations = parsed !== null && typeof parsed === 'object' && Array.isArray((parsed as { operations?: unknown }).operations)
    ? ((parsed as { operations: ManifestOperation[] }).operations)
    : [];

  const seen = new Set<string>();
  const found: SearchMatch[] = [];

  for (const operation of operations) {
    const label = typeof operation.name === 'string' ? operation.name : undefined;
    const file = typeof operation.path === 'string' ? operation.path : undefined;

    if (label === undefined || seen.has(label)) {
      continue;
    }

    const lower = label.toLowerCase();

    if (wanted.some((term) => lower.includes(term))) {
      seen.add(label);
      found.push({ label, file });
    }

    if (found.length >= limit) {
      break;
    }
  }

  return found;
}

/**
 * Finds operation names that match `query`. Uses `graphify query` against the
 * cached graph when one exists, and falls back to the curation manifest's own
 * operations otherwise. Never throws.
 */
export function search(target: string, query: string, limit: number = DEFAULT_LIMIT): SearchResult {
  const wanted = terms(query);
  const graphPath = graphCachePath(target);

  if (existsSync(graphPath)) {
    const answer = runGraphify(['query', query, '--budget', '1000', '--graph', graphPath]);

    if (answer !== undefined) {
      const matches = matchesFromQuery(answer, wanted, limit);

      if (matches.length > 0) {
        return { matches, available: true };
      }
    }

    return { matches: matchesFromManifest(target, wanted, limit), available: true };
  }

  return { matches: matchesFromManifest(target, wanted, limit), available: false };
}

/** Flags `brud search` accepts beyond the global ones. */
export const SEARCH_FLAGS = { value: ['target'] } as const;

/**
 * `brud search <query>`: finds operation names that match a capability the caller
 * wants. Reads the cached code graph when present and the curation manifest
 * otherwise. Writes nothing and never fails; exit 2 only when no query is given.
 */
export async function runSearch(io: Io, style: Style, args: ParsedArgs): Promise<number> {
  const cwd = (io as { cwd?: string }).cwd ?? process.cwd();
  const query = args.positionals.join(' ').trim();
  const target = flagText(args, 'target') ?? cwd;

  if (query === '') {
    io.err('brud search: give a query, for example: brud search "Image Export"\n');

    return 2;
  }

  const result = search(target, query);
  const report = { query, available: result.available, matches: result.matches };

  printData(io, style, report, () => {
    if (result.matches.length === 0) {
      return result.available
        ? `No symbols match "${query}". Try a shorter or different term.\n`
        : `No code graph or curation manifest found at ${target}. Run "brud wrap --curate" first, or add an operation name you know with "brud wrap --add-tool".\n`;
    }

    const lines = result.matches.map((match) => `  ${match.label}${match.file === undefined ? '' : `  (${match.file})`}`);

    return `${String(result.matches.length)} match(es) for "${query}":\n${lines.join('\n')}\n\nAdd one with: brud wrap --add-tool <operation>\n`;
  });

  return 0;
}
