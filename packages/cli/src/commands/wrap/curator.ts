import type { AdapterProfile } from './types.js';

/** One operation discovered by the compiler, before any curation. */
export interface CuratedOperation {
  /** The operation name within its unit, e.g. `listUsers` or `Account.balance`. */
  readonly name: string;
  /** The kind word the generated participant serves, e.g. `invoice`. */
  readonly kind: string;
  /** The host source unit's relative path. */
  readonly path: string;
  readonly profile: AdapterProfile;
}

/** The structural hubs a code graph reports; the names and files that carry the architecture. */
export interface GraphHubs {
  /** Distinct node labels at the top of the connection ranking (e.g. `listUsers()`, `InvoiceService`). */
  readonly nodes: readonly string[];
  /** Source files that hold the top-ranked nodes. */
  readonly files: readonly string[];
  /** Symbol-level god nodes with their edge counts, when the graph reports them. */
  readonly godNodes?: readonly { readonly label: string; readonly degree: number }[];
}

/** One curated operation, tagged with why it was kept. */
export interface CuratedEntry extends CuratedOperation {
  /** `hub` when a code graph selected it, `heuristic` when structure was unavailable. */
  readonly reason: 'hub' | 'heuristic';
}

/** How many operations to keep by default when no explicit target is given. */
export const DEFAULT_CURATION_LIMIT = 100;

/** The most operations any one file may contribute, so a few large hubs cannot starve breadth. */
export const PER_FILE_CAP = 5;

const WEB_LIMIT = 40;
const SERVICE_LIMIT = 40;
const REST_LIMIT = 20;

/** Normalizes a graph node label to a bare symbol name: `listUsers()` → `listusers`. */
function normalizeLabel(label: string): string {
  return label
    .replace(/\(\)$/u, '')
    .replace(/\.[A-Za-z0-9_$]+$/u, '')
    .toLowerCase();
}

/** The final path segment of an operation name: `Account.balance` → `balance`. */
function leafName(name: string): string {
  return name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;
}

/** Path segments that usually mark a domain unit rather than a shared helper. */
const SERVICE_HINTS = ['service', 'controller', 'handler', 'router', 'route', 'repository', 'store', 'gateway', 'api', 'model'];
const UTILITY_HINTS = ['utils', 'util', 'helpers', 'helper', 'constants', 'types', 'config'];

function stemOf(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1);
  const dot = file.lastIndexOf('.');

  return (dot > 0 ? file.slice(0, dot) : file).toLowerCase();
}

function isServiceLike(operation: CuratedOperation): boolean {
  const stem = stemOf(operation.path);
  const kind = operation.kind.toLowerCase();

  return SERVICE_HINTS.some((hint) => stem.includes(hint) || kind.includes(hint));
}

function isUtilityLike(operation: CuratedOperation): boolean {
  const stem = stemOf(operation.path);
  const leaf = leafName(operation.name).toLowerCase();

  return UTILITY_HINTS.some((hint) => stem.includes(hint))
    || /^(is|has|to|from|parse|format|clamp|assert|normalize|ensure|make|create|clone|merge|noop|debounce|throttle)[A-Z]/u.test(leafName(operation.name));
}

function byKey(left: CuratedOperation, right: CuratedOperation): number {
  const leftKey = `${left.kind}.${left.name}`;
  const rightKey = `${right.kind}.${right.name}`;

  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

/** Removes duplicates while keeping first-seen order, so a caller's ranking is preserved. */
function dedupe(operations: readonly CuratedOperation[]): CuratedOperation[] {
  const seen = new Set<string>();
  const out: CuratedOperation[] = [];

  for (const operation of operations) {
    const key = `${operation.kind}\u0000${operation.name}`;

    if (!seen.has(key)) {
      seen.add(key);
      out.push(operation);
    }
  }

  return out;
}

/** Orders a bucket deterministically by kind and name before it is sliced. */
function ordered(operations: readonly CuratedOperation[]): CuratedOperation[] {
  return [...operations].sort(byKey);
}

/** Trims a ranked list so no single file contributes more than `cap` operations. */
function capPerFile<T extends CuratedOperation>(operations: readonly T[], cap: number): T[] {
  const used = new Map<string, number>();
  const out: T[] = [];

  for (const operation of operations) {
    const count = used.get(operation.path) ?? 0;

    if (count >= cap) {
      continue;
    }

    used.set(operation.path, count + 1);
    out.push(operation);
  }

  return out;
}

/**
 * Keeps the operations that sit on the graph's hubs. An operation qualifies when
 * its symbol (or one of its dotted segments) matches a hub node label, or when its
 * unit is one of the hub files. Symbol-level god nodes rank strongest; the result
 * is deduped, capped per file and finally at `limit`.
 */
function curateFromGraph(operations: readonly CuratedOperation[], graph: GraphHubs, limit: number): CuratedEntry[] {
  const labels = new Set(graph.nodes.map(normalizeLabel));
  const files = new Set(graph.files.map((file) => file.replace(/\\/gu, '/')));
  const godLabels = new Set((graph.godNodes ?? []).map((node) => normalizeLabel(node.label)));

  const score = (operation: CuratedOperation): number => {
    const segments = operation.name.split('.').map((segment) => segment.toLowerCase());
    const leaf = leafName(operation.name).toLowerCase();
    let points = 0;

    if (godLabels.has(leaf) || segments.some((segment) => godLabels.has(segment))) {
      points += 10;
    }

    if (labels.has(leaf) || segments.some((segment) => labels.has(segment))) {
      points += 5;
    }

    if (labels.has(operation.kind.toLowerCase())) {
      points += 2;
    }

    if (files.has(operation.path)) {
      points += 1;
    }

    return points;
  };

  const matches = operations
    .map((operation) => ({ operation, points: score(operation) }))
    .filter((entry) => entry.points > 0)
    .sort((left, right) => right.points - left.points || byKey(left.operation, right.operation))
    .map((entry) => entry.operation);

  return capPerFile(dedupe(matches), PER_FILE_CAP).slice(0, limit).map((operation) => ({ ...operation, reason: 'hub' as const }));
}

/**
 * Ranks operations without a graph: web controllers first, then domain services,
 * then everything else, with utility modules last. Deterministic for a given input.
 */
function curateByHeuristic(operations: readonly CuratedOperation[], limit: number): CuratedEntry[] {
  const web = operations.filter((operation) => operation.profile === 'W');
  const service = operations.filter((operation) => operation.profile !== 'W' && isServiceLike(operation) && !isUtilityLike(operation));
  const rest = operations.filter((operation) => operation.profile !== 'W' && !isServiceLike(operation) && !isUtilityLike(operation));
  const utility = operations.filter((operation) => isUtilityLike(operation) && operation.profile !== 'W');

  const chosen = [
    ...dedupe(ordered(web)).slice(0, WEB_LIMIT),
    ...dedupe(ordered(service)).slice(0, SERVICE_LIMIT),
    ...dedupe(ordered(rest)).slice(0, REST_LIMIT),
  ];

  // Utilities are only a last resort, when the ranked set is still short of the limit.
  const withUtilities = chosen.length >= limit ? chosen : [...chosen, ...dedupe(ordered(utility))];

  return capPerFile(dedupe(withUtilities), PER_FILE_CAP).slice(0, limit).map((operation) => ({ ...operation, reason: 'heuristic' as const }));
}

/**
 * Narrows the full operation set to the operations worth exposing. With a code
 * graph, only hub operations are kept; without one, the heuristic ranking is
 * used. Either way the result is deduped, sorted and capped at `limit`.
 */
export function curateOperations(
  operations: readonly CuratedOperation[],
  graph: GraphHubs | null,
  limit: number = DEFAULT_CURATION_LIMIT,
): CuratedEntry[] {
  if (graph !== null && (graph.nodes.length > 0 || graph.files.length > 0)) {
    const fromGraph = curateFromGraph(operations, graph, limit);

    // A graph that covers none of the operations is not useful; fall back rather than return nothing.
    if (fromGraph.length > 0) {
      return fromGraph;
    }
  }

  return curateByHeuristic(operations, limit);
}
