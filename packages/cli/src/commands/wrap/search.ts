import { flagText, type ParsedArgs } from '../../core/args.js';
import type { Io } from '../../core/io.js';
import { printData, type Style } from '../../core/report.js';
import { ensureGraphify } from './graphifyBridge.js';

/** A graph node that matched a search query. */
export interface SearchMatch {
  readonly label: string;
  readonly file: string | undefined;
}

/** Splits a query into lower-case terms, dropping empties. */
function terms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[\s._-]+/u)
    .filter((term) => term.length > 0);
}

/** Scores a label against the query terms: exact label hits rank highest, then prefix, then substring. */
function score(label: string, wanted: readonly string[]): number {
  const lower = label.toLowerCase();
  let total = 0;

  for (const term of wanted) {
    if (lower === term) {
      total += 5;
    } else if (lower.startsWith(term)) {
      total += 3;
    } else if (lower.includes(term)) {
      total += 1;
    }
  }

  return total;
}

/**
 * Searches the code graph for symbols matching `query`. Returns matches ranked by
 * relevance, or an empty list when no graph is available. Never throws.
 */
export function searchGraph(query: string, target: string): { readonly matches: readonly SearchMatch[]; readonly available: boolean } {
  const bridge = ensureGraphify(target);

  if (bridge.hubs === null) {
    return { matches: [], available: false };
  }

  const wanted = terms(query);
  const seen = new Set<string>();
  const matches: SearchMatch[] = [];

  for (const label of bridge.hubs.nodes) {
    const relevance = score(label, wanted);

    if (relevance > 0 && !seen.has(label)) {
      seen.add(label);
      matches.push({ label, file: undefined });
    }
  }

  matches.sort((left, right) => score(right.label, wanted) - score(left.label, wanted) || left.label.localeCompare(right.label));

  return { matches, available: true };
}

/** Flags `brud search` accepts beyond the global ones. */
export const SEARCH_FLAGS = { value: ['target'] } as const;

/**
 * `brud search <query>`: finds operation names that match a capability the caller
 * wants, using the code graph when present. It is a lookup helper for agents; it
 * writes nothing and never fails when the graph is unavailable.
 */
export async function runSearch(io: Io, style: Style, args: ParsedArgs): Promise<number> {
  const query = args.positionals.join(' ').trim();
  const target = flagText(args, 'target') ?? '.';

  if (query === '') {
    io.err('brud search: give a query, for example: brud search "Image Export"\n');

    return 2;
  }

  const result = searchGraph(query, target);
  const report = { query, available: result.available, matches: result.matches };

  printData(io, style, report, () => {
    if (!result.available) {
      return `No code graph is available for ${target}. Wrap the project first, or use an operation name you already know with "brud wrap --add-tool".\n`;
    }

    if (result.matches.length === 0) {
      return `No symbols match "${query}". Try a shorter or different term.\n`;
    }

    const lines = result.matches.map((match) => `  ${match.label}${match.file === undefined ? '' : `  (${match.file})`}`);

    return `${String(result.matches.length)} match(es) for "${query}":\n${lines.join('\n')}\n\nAdd one with: brud wrap --add-tool <operation>\n`;
  });

  return 0;
}
