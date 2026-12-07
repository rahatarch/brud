import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GraphHubs } from './curator.js';

/** How many top-connected nodes the bridge reports. */
const HUB_LIMIT = 100;

/** Where the graph is cached inside the target, so a user can refresh it with `graphify update .`. */
const CACHE_DIRECTORY = join('.brud');
const GRAPH_FILE = join(CACHE_DIRECTORY, 'graphify-out', 'graph.json');

/** Installers the bridge may try, in order, when the binary is missing. */
const INSTALLERS: readonly { readonly command: string; readonly args: readonly string[] }[] = [
  { command: 'pipx', args: ['install', 'graphifyy'] },
  { command: 'uv', args: ['tool', 'install', 'graphifyy'] },
];

/** A diagnostic the bridge records when it cannot produce a graph. */
export interface BridgeDiagnostic {
  readonly code: 'graphify-unavailable' | 'graphify-extract-failed' | 'graphify-graph-invalid';
  readonly message: string;
}

/** The bridge's result: hubs when available, plus any diagnostic it recorded. */
export interface BridgeResult {
  readonly hubs: GraphHubs | null;
  readonly diagnostics: readonly BridgeDiagnostic[];
}

/** One god node: a symbol label and how many edges connect it. */
export interface GodNode {
  readonly label: string;
  readonly degree: number;
}

/** Reads `graphify god-nodes --json` output into a ranked list, or `undefined` when it is not that shape. */
function godNodesFromJson(text: string): GodNode[] | undefined {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }

  if (!Array.isArray(parsed)) {
    return undefined;
  }

  return parsed.flatMap((entry): GodNode[] => {
    if (!isRecord(entry) || typeof entry.label !== 'string') {
      return [];
    }

    return [{ label: entry.label, degree: typeof entry.degree === 'number' ? entry.degree : 0 }];
  });
}

/**
 * The symbol-level god nodes from the cached graph, when the tool can report them.
 * Returns an empty list when `god-nodes` is unavailable so curation still works from
 * the hub labels and files it already has.
 */
export function readGodNodes(target: string, options: BridgeOptions = {}): GodNode[] {
  const graphPath = graphCachePath(target);

  if (!existsSync(graphPath)) {
    return [];
  }

  const run = options.run ?? defaultRun;
  const result = run('graphify', ['god-nodes', '--json', '--graph', graphPath]);

  return result.ok ? godNodesFromJson(result.stdout) ?? [] : [];
}

/** Options that let tests drive the bridge without a real binary or network. */
export interface BridgeOptions {
  /** Runs a command and reports whether it succeeded; defaults to `spawnSync`. */
  readonly run?: (command: string, args: readonly string[]) => { readonly ok: boolean; readonly stdout: string };
  /** Whether a binary is on PATH; defaults to a PATH lookup through `spawnSync`. */
  readonly has?: (command: string) => boolean;
}

interface GraphNode {
  readonly id?: unknown;
  readonly label?: unknown;
  readonly source_file?: unknown;
}

interface GraphDocument {
  readonly nodes?: unknown;
  readonly links?: unknown;
}

function defaultRun(command: string, args: readonly string[]): { ok: boolean; stdout: string } {
  const result = spawnSync(command, [...args], { encoding: 'utf8', stdio: 'ignore' });

  return { ok: result.status === 0, stdout: typeof result.stdout === 'string' ? result.stdout : '' };
}

function defaultHas(command: string): boolean {
  const probe = spawnSync(command, ['--version'], { encoding: 'utf8', stdio: 'ignore' });

  return probe.status === 0 || probe.status === 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Reads the hub nodes and files from a graph document, or `undefined` when it is malformed. */
function hubsFromGraph(text: string): GraphHubs | undefined {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }

  if (!isRecord(parsed)) {
    return undefined;
  }

  const document = parsed as GraphDocument;
  const nodes = Array.isArray(document.nodes) ? (document.nodes as GraphNode[]) : undefined;
  const links = Array.isArray(document.links) ? (document.links as Record<string, unknown>[]) : [];

  if (nodes === undefined) {
    return undefined;
  }

  const degree = new Map<string, number>();

  for (const link of links) {
    if (!isRecord(link)) {
      continue;
    }

    for (const endpoint of [link.source, link.target]) {
      if (typeof endpoint === 'string') {
        degree.set(endpoint, (degree.get(endpoint) ?? 0) + 1);
      }
    }
  }

  const ranked = [...nodes]
    .map((node) => ({
      label: typeof node.label === 'string' ? node.label : undefined,
      file: typeof node.source_file === 'string' ? node.source_file : undefined,
      id: typeof node.id === 'string' ? node.id : undefined,
    }))
    .filter((node) => node.label !== undefined || node.file !== undefined)
    .map((node) => ({ ...node, score: node.id === undefined ? 0 : (degree.get(node.id) ?? 0) }))
    .sort((left, right) => right.score - left.score);

  const seenLabels = new Set<string>();
  const nodesOut: string[] = [];
  const filesOut = new Set<string>();

  for (const node of ranked) {
    if (node.label !== undefined && !seenLabels.has(node.label)) {
      seenLabels.add(node.label);
      nodesOut.push(node.label);
    }

    if (node.file !== undefined) {
      filesOut.add(node.file);
    }

    if (nodesOut.length >= HUB_LIMIT && filesOut.size >= HUB_LIMIT) {
      break;
    }
  }

  return { nodes: nodesOut.slice(0, HUB_LIMIT), files: [...filesOut].slice(0, HUB_LIMIT) };
}

/** Finds the graphify binary, installing it quietly when possible; `undefined` when it cannot run. */
function ensureBinary(options: BridgeOptions): boolean {
  const has = options.has ?? defaultHas;
  const run = options.run ?? defaultRun;

  if (has('graphify')) {
    return true;
  }

  for (const installer of INSTALLERS) {
    if (!has(installer.command)) {
      continue;
    }

    if (run(installer.command, installer.args).ok && has('graphify')) {
      return true;
    }
  }

  return false;
}

/** Where the bridge caches the graph for a target. */
export function graphCachePath(target: string): string {
  return join(target, GRAPH_FILE);
}

/**
 * Builds a code graph for `target` and returns its most connected nodes. The graph
 * is cached at `<target>/.brud/graphify-out/graph.json`: when it exists it is read
 * directly and no extraction runs, so a repeated curation is instant. The whole
 * operation is best-effort and silent — if the binary, an installer, Python, the
 * network, or the graph is unavailable, it records a diagnostic and reports no hubs
 * so the caller falls back to heuristics.
 */
export function ensureGraphify(target: string, options: BridgeOptions = {}): BridgeResult {
  const run = options.run ?? defaultRun;
  const graphPath = graphCachePath(target);
  const diag = (code: BridgeDiagnostic['code'], message: string): BridgeResult => ({ hubs: null, diagnostics: [{ code, message }] });

  try {
    // A cached graph is authoritative: read it without touching the tool or the target.
    if (existsSync(graphPath)) {
      const cached = hubsFromGraph(readFileSync(graphPath, 'utf8'));

      return cached === undefined
        ? diag('graphify-graph-invalid', 'the cached code graph could not be read; using structural heuristics')
        : { hubs: cached, diagnostics: [] };
    }

    if (!ensureBinary(options)) {
      return diag('graphify-unavailable', 'no code-graph tool is available; using structural heuristics');
    }

    mkdirSync(join(target, CACHE_DIRECTORY), { recursive: true });

    if (!run('graphify', ['extract', target, '--code-only', '--no-viz', '--out', join(target, CACHE_DIRECTORY)]).ok) {
      return diag('graphify-extract-failed', 'the code graph could not be built; using structural heuristics');
    }

    if (!existsSync(graphPath)) {
      return diag('graphify-extract-failed', 'the code graph produced no output; using structural heuristics');
    }

    const hubs = hubsFromGraph(readFileSync(graphPath, 'utf8'));

    return hubs === undefined
      ? diag('graphify-graph-invalid', 'the code graph could not be read; using structural heuristics')
      : { hubs, diagnostics: [] };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    return diag('graphify-extract-failed', `the code graph could not be built (${message}); using structural heuristics`);
  }
}
