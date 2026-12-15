import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The result of one external command. */
export interface CommandRun {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `command args...` in `cwd`. Injected by tests. */
export type CommandRunner = (command: string, args: readonly string[], cwd: string) => Promise<CommandRun>;

/** A compressed graph node: what an AI needs to decide exposure. */
export interface CompressedNode {
  readonly label: string;
  readonly file: string | null;
  readonly degree: number;
}

/** A compressed graph edge. Endpoints are node labels. */
export interface CompressedEdge {
  readonly from: string;
  readonly to: string;
  readonly relation: string;
}

/** The reduced graph the agent slices and serves. */
export interface CompressedGraph {
  readonly nodes: readonly CompressedNode[];
  readonly edges: readonly CompressedEdge[];
}

/** The graph could not be produced. */
export class GraphifyError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'GraphifyError';
    this.code = code;
  }
}

/** The graph cache the agent owns: inside `.brudos/`, never `.brud/`. */
export function graphCacheDir(target: string): string {
  return join(target, '.brudos', 'cache');
}

/** Where Graphify writes when `--out <dir>` is given: `<dir>/graphify-out/graph.json`. */
export function graphCachePath(target: string): string {
  return join(graphCacheDir(target), 'graphify-out', 'graph.json');
}

/** Default runner: spawn the command, capture output. */
export function defaultCommandRunner(command: string, args: readonly string[], cwd: string): Promise<CommandRun> {
  return new Promise((done, fail) => {
    const child = spawn(command, [...args], {
      cwd,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    child.once('error', fail);
    child.once('close', (code) => { done({ code, stdout, stderr }); });
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Ensures a graph exists for `target`, building it with Graphify when absent.
 *
 * Graphify is invoked with `--out <target>/.brudos/cache`, so its output lands
 * at `<target>/.brudos/cache/graphify-out/graph.json`. Nothing outside the
 * agent's `.brudos/` directory is written. The tool is never installed here.
 */
export async function ensureGraph(
  target: string,
  options: { readonly run?: CommandRunner; readonly refresh?: boolean } = {},
): Promise<string> {
  const run = options.run ?? defaultCommandRunner;
  const path = graphCachePath(target);

  if (!options.refresh && existsSync(path)) {
    return path;
  }

  let version: CommandRun;
  try {
    version = await run('graphify', ['--version'], target);
  } catch (error: unknown) {
    throw new GraphifyError(
      'GRAPHIFY_UNAVAILABLE',
      `The Graphify tool is not available (${error instanceof Error ? error.message : String(error)}). Install "graphifyy" and put "graphify" on PATH, then retry.`,
    );
  }

  if (version.code !== 0) {
    throw new GraphifyError('GRAPHIFY_UNAVAILABLE', 'The Graphify tool is not available. Install "graphifyy" and put "graphify" on PATH, then retry.');
  }

  const outDir = graphCacheDir(target);
  await mkdir(outDir, { recursive: true });

  const extracted = await run('graphify', ['extract', target, '--code-only', '--no-viz', '--out', outDir], target);

  if (extracted.code !== 0) {
    throw new GraphifyError('GRAPHIFY_EXTRACT_FAILED', `Graphify could not build a graph: ${(extracted.stderr.trim() || extracted.stdout.trim() || `exit ${String(extracted.code)}`).slice(0, 2000)}`);
  }

  if (!existsSync(path)) {
    throw new GraphifyError('GRAPHIFY_EXTRACT_FAILED', `Graphify did not write ${path}`);
  }

  return path;
}

/** Reads and parses a graph document. */
export async function readGraph(path: string): Promise<unknown> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error: unknown) {
    throw new GraphifyError('GRAPH_READ_FAILED', `Could not read the graph at ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new GraphifyError('GRAPH_INVALID', `The graph at ${path} is not valid JSON`);
  }
}

/**
 * Reduces a Graphify document to `{ label, file, degree }` nodes and
 * `{ from, to, relation }` edges. Metadata (`_origin`, `_ts_fields`,
 * `norm_label`, community, confidence) is dropped.
 */
export function compressGraph(document: unknown): CompressedGraph {
  if (!isRecord(document)) {
    throw new GraphifyError('GRAPH_INVALID', 'The graph document must be a JSON object');
  }

  const rawNodes = Array.isArray(document.nodes) ? document.nodes : [];
  const rawLinks = Array.isArray(document.links) ? document.links : [];

  const idToLabel = new Map<string, string>();
  const degree = new Map<string, number>();

  for (const node of rawNodes) {
    if (!isRecord(node)) {
      continue;
    }
    const id = typeof node.id === 'string' ? node.id : undefined;
    const label = typeof node.label === 'string' && node.label.length > 0 ? node.label : undefined;
    if (id !== undefined && label !== undefined) {
      idToLabel.set(id, label);
    }
  }

  for (const link of rawLinks) {
    if (!isRecord(link)) {
      continue;
    }
    for (const endpoint of [link.source, link.target]) {
      if (typeof endpoint === 'string') {
        degree.set(endpoint, (degree.get(endpoint) ?? 0) + 1);
      }
    }
  }

  const nodes: CompressedNode[] = [];
  for (const node of rawNodes) {
    if (!isRecord(node)) {
      continue;
    }
    const id = typeof node.id === 'string' ? node.id : undefined;
    const label = typeof node.label === 'string' && node.label.length > 0
      ? node.label
      : (id !== undefined ? (idToLabel.get(id) ?? id) : undefined);

    if (label === undefined) {
      continue;
    }

    nodes.push({
      label,
      file: typeof node.source_file === 'string' ? node.source_file : null,
      degree: id === undefined ? 0 : (degree.get(id) ?? 0),
    });
  }

  nodes.sort((left, right) => {
    if (left.label !== right.label) {
      return left.label < right.label ? -1 : 1;
    }
    if (left.file !== right.file) {
      return (left.file ?? '') < (right.file ?? '') ? -1 : 1;
    }
    return right.degree - left.degree;
  });

  const edges: CompressedEdge[] = [];
  for (const link of rawLinks) {
    if (!isRecord(link) || typeof link.source !== 'string' || typeof link.target !== 'string') {
      continue;
    }
    const from = idToLabel.get(link.source) ?? link.source;
    const to = idToLabel.get(link.target) ?? link.target;
    if (from === '' || to === '') {
      continue;
    }
    edges.push({ from, to, relation: typeof link.relation === 'string' && link.relation.length > 0 ? link.relation : 'related' });
  }

  edges.sort((left, right) => {
    if (left.from !== right.from) {
      return left.from < right.from ? -1 : 1;
    }
    if (left.to !== right.to) {
      return left.to < right.to ? -1 : 1;
    }
    return left.relation < right.relation ? -1 : left.relation > right.relation ? 1 : 0;
  });

  return { nodes, edges };
}
