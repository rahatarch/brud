import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The result of one external command. */
export interface CommandRun {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `command args...` in `cwd`. Injected by tests. */
export type CommandRunner = (command: string, args: readonly string[], cwd: string) => Promise<CommandRun>;

/** Installers tried in order when `graphify` is not on PATH, matching the CLI bridge. */
export const GRAPHIFY_INSTALLERS: readonly { readonly command: string; readonly args: readonly string[] }[] = [
  { command: 'pipx', args: ['install', 'graphifyy'] },
  { command: 'uv', args: ['tool', 'install', 'graphifyy'] },
];

/** What provisioning did for one analyze call. */
export interface GraphifyProvision {
  /** True when this call installed Graphify. */
  readonly installedNow: boolean;
  /** The install command that ran, for example `pipx install graphifyy`. */
  readonly command: string | null;
  /** The version Graphify reported after provisioning, when it could be read. */
  readonly version: string | null;
  /** The command used for graphify: `graphify` when on PATH, or an absolute path. Null when no invocation happened (cached graph). */
  readonly path: string | null;
}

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

/** The graph path and how it was provisioned. */
export interface EnsureGraphResult {
  readonly path: string;
  readonly provision: GraphifyProvision;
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

/** Whether a command can run; `--version` exiting 0 or 1 means it is present (the CLI bridge rule). */
async function commandAvailable(run: CommandRunner, command: string, cwd: string): Promise<boolean> {
  try {
    const probe = await run(command, ['--version'], cwd);
    return probe.code === 0 || probe.code === 1;
  } catch {
    return false;
  }
}

function graphifyBinaryName(): string {
  return process.platform === 'win32' ? 'graphify.exe' : 'graphify';
}

/**
 * Candidate paths where pipx and uv install executables. Checked only when the
 * PATH probe fails, so an install that is not yet on PATH is still usable.
 */
export function graphifySearchPaths(): string[] {
  const home = homedir();
  const bin = graphifyBinaryName();
  const bases = [
    process.env.PIPX_BIN_DIR,
    process.env.UV_TOOL_BIN_DIR,
    process.env.XDG_BIN_HOME,
    join(home, '.local', 'bin'),
    join(home, '.cargo', 'bin'),
  ].filter((dir): dir is string => typeof dir === 'string' && dir.length > 0);

  const candidates = bases.map((dir) => join(dir, bin));
  const venvBin = process.platform === 'win32' ? 'Scripts' : 'bin';

  for (const venv of [
    join(home, '.local', 'pipx', 'venvs', 'graphifyy'),
    join(home, '.local', 'share', 'uv', 'tools', 'graphifyy'),
  ]) {
    candidates.push(join(venv, venvBin, bin));
  }

  return [...new Set(candidates)];
}

/** The first known install path that holds a file, plus every path that was checked. */
function findInstalledGraphify(): { readonly path: string | null; readonly searched: readonly string[] } {
  const searched = graphifySearchPaths();

  for (const candidate of searched) {
    try {
      if (statSync(candidate).isFile()) {
        return { path: candidate, searched };
      }
    } catch {
      // Not there; keep looking.
    }
  }

  return { path: null, searched };
}

/** Finds a runnable graphify: on PATH first, then in the known install directories. */
async function probeGraphify(run: CommandRunner, cwd: string): Promise<{ readonly command: string | null; readonly searched: readonly string[] }> {
  if (await commandAvailable(run, 'graphify', cwd)) {
    return { command: 'graphify', searched: [] };
  }

  const found = findInstalledGraphify();
  if (found.path !== null && await commandAvailable(run, found.path, cwd)) {
    return { command: found.path, searched: found.searched };
  }

  return { command: null, searched: found.searched };
}

/** The version Graphify reports, or null when it cannot be read. */
async function graphifyVersion(run: CommandRunner, command: string, cwd: string): Promise<string | null> {
  try {
    const probe = await run(command, ['--version'], cwd);
    if (probe.code !== 0) {
      return null;
    }
    return probe.stdout.trim().split('\n')[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Makes Graphify available, installing `graphifyy` through pipx or uv when the
 * binary is missing. Mirrors the CLI bridge's order; it does not import it.
 * After an install, a PATH miss falls back to the known install directories.
 */
async function provisionGraphify(
  target: string,
  run: CommandRunner,
): Promise<{ readonly command: string; readonly provision: GraphifyProvision }> {
  const initial = await probeGraphify(run, target);
  if (initial.command !== null) {
    return {
      command: initial.command,
      provision: {
        installedNow: false,
        command: null,
        version: await graphifyVersion(run, initial.command, target),
        path: initial.command,
      },
    };
  }

  const attempts: string[] = [];
  let searched: readonly string[] = initial.searched;

  for (const installer of GRAPHIFY_INSTALLERS) {
    if (!(await commandAvailable(run, installer.command, target))) {
      attempts.push(`${installer.command}: not available`);
      continue;
    }

    let result: CommandRun;
    try {
      result = await run(installer.command, installer.args, target);
    } catch (error: unknown) {
      attempts.push(`${installer.command} ${installer.args.join(' ')}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }

    const label = `${installer.command} ${installer.args.join(' ')}`;
    attempts.push(`${label}: exit ${String(result.code)}`);

    if (result.code === 0) {
      const resolved = await probeGraphify(run, target);
      searched = resolved.searched.length > 0 ? resolved.searched : searched;

      if (resolved.command !== null) {
        return {
          command: resolved.command,
          provision: {
            installedNow: true,
            command: label,
            version: await graphifyVersion(run, resolved.command, target),
            path: resolved.command,
          },
        };
      }
    }
  }

  throw new GraphifyError(
    'GRAPHIFY_UNAVAILABLE',
    `Graphify is not on PATH and could not be installed or found. Attempts: ${attempts.join('; ')}. Searched: ${searched.join(', ')}. Install "graphifyy" manually and retry.`,
  );
}

/**
 * Ensures a graph exists for `target`, provisioning Graphify and building the
 * graph when absent.
 *
 * Graphify is invoked with `--out <target>/.brudos/cache`, so its output lands
 * at `<target>/.brudos/cache/graphify-out/graph.json`. Nothing outside the
 * agent's `.brudos/` directory is written. When Graphify is resolved from a
 * known install directory, every subsequent invocation uses that absolute path.
 */
export async function ensureGraph(
  target: string,
  options: { readonly run?: CommandRunner; readonly refresh?: boolean } = {},
): Promise<EnsureGraphResult> {
  const run = options.run ?? defaultCommandRunner;
  const path = graphCachePath(target);

  if (!options.refresh && existsSync(path)) {
    return { path, provision: { installedNow: false, command: null, version: null, path: null } };
  }

  const { command, provision } = await provisionGraphify(target, run);
  const outDir = graphCacheDir(target);
  await mkdir(outDir, { recursive: true });

  const extracted = await run(command, ['extract', target, '--code-only', '--no-viz', '--out', outDir], target);

  if (extracted.code !== 0) {
    throw new GraphifyError('GRAPHIFY_EXTRACT_FAILED', `Graphify could not build a graph: ${(extracted.stderr.trim() || extracted.stdout.trim() || `exit ${String(extracted.code)}`).slice(0, 2000)}`);
  }

  if (!existsSync(path)) {
    throw new GraphifyError('GRAPHIFY_EXTRACT_FAILED', `Graphify did not write ${path}`);
  }

  return { path, provision };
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
