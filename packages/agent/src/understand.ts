import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import {
  ensureGraph,
  readGraph,
  compressGraph,
  type CommandRunner,
  type CompressedEdge,
  type CompressedNode,
  type GraphifyError,
  type GraphifyProvision,
} from './graphify.js';

/** A structured error returned instead of throwing. */
export interface AgentError {
  readonly code: string;
  readonly message: string;
}

/** Default number of nodes in one group when the caller does not choose. */
export const DEFAULT_GROUP_SIZE = 500;

const SCHEMA_VERSION = 1;
const STATE_DIR = '.brudos';
const GRAPH_DIR = 'graph';
const UNREAD = 'unread' as const;

/** A group of nodes and the edges touching them. */
export interface GraphGroup {
  readonly serial: number;
  readonly nodes: readonly CompressedNode[];
  readonly edges: readonly CompressedEdge[];
}

export type GroupStatus = 'unread' | 'read' | 'skipped';

interface GroupRecord {
  readonly serial: number;
  status: GroupStatus;
  updatedAt?: string;
}

interface GraphManifest {
  readonly schemaVersion: number;
  readonly target: string;
  readonly totalNodes: number;
  readonly totalEdges: number;
  readonly totalGroups: number;
  readonly groupSize: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly groups: GroupRecord[];
}

interface GroupsDocument {
  readonly schemaVersion: number;
  readonly target: string;
  readonly groupSize: number;
  readonly groups: readonly GraphGroup[];
}

/** The agent-owned paths under `<target>/.brudos/`. */
export interface AgentPaths {
  readonly stateDir: string;
  readonly graphDir: string;
  readonly groupsPath: string;
  readonly manifestPath: string;
  readonly judgmentsPath: string;
}

export function agentPaths(target: string): AgentPaths {
  const stateDir = join(target, STATE_DIR);
  const graphDir = join(stateDir, GRAPH_DIR);
  return {
    stateDir,
    graphDir,
    groupsPath: join(graphDir, 'groups.json'),
    manifestPath: join(graphDir, 'manifest.json'),
    judgmentsPath: join(stateDir, 'judgments.json'),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readJson(path: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function asManifest(value: unknown): GraphManifest | undefined {
  if (!isRecord(value) || !Array.isArray(value.groups) || typeof value.totalGroups !== 'number') {
    return undefined;
  }
  return value as unknown as GraphManifest;
}

async function loadManifest(target: string): Promise<GraphManifest | undefined> {
  return asManifest(await readJson(agentPaths(target).manifestPath));
}

function notAnalyzed(target: string): AgentError {
  return {
    code: 'NOT_ANALYZED',
    message: `No graph analysis exists for ${target}. Run brud_analyze first.`,
  };
}

function graphError(error: unknown): AgentError {
  const code = (error as Partial<GraphifyError>).code;
  return {
    code: typeof code === 'string' ? code : 'ANALYZE_FAILED',
    message: error instanceof Error ? error.message : String(error),
  };
}

function chunkNodes(nodes: readonly CompressedNode[], edges: readonly CompressedEdge[], size: number): GraphGroup[] {
  const groups: GraphGroup[] = [];

  for (let start = 0; start < nodes.length; start += size) {
    const chunk = nodes.slice(start, start + size);
    const labels = new Set(chunk.map((node) => node.label));
    const touching = edges.filter((edge) => labels.has(edge.from) || labels.has(edge.to));
    groups.push({ serial: groups.length + 1, nodes: chunk, edges: touching });
  }

  return groups;
}

/** What `brud_analyze` accepts. */
export interface AnalyzeInput {
  readonly path: string;
  readonly groupSize?: number;
  readonly refresh?: boolean;
}

/** What `brud_analyze` returns. */
export interface AnalyzeResult {
  readonly ok: boolean;
  readonly target: string;
  readonly graphPath: string;
  readonly totalNodes: number;
  readonly totalEdges: number;
  readonly totalGroups: number;
  readonly groupSize: number;
  readonly groupsPath: string;
  readonly manifestPath: string;
  readonly graphify?: GraphifyProvision;
  readonly error?: AgentError;
}

/** Options for tests and embedding. */
export interface UnderstandOptions {
  readonly run?: CommandRunner;
  readonly now?: () => Date;
}

/**
 * Runs Graphify, compresses the graph, and slices it into fixed-size groups
 * stored under `.brudos/graph/`. The total is fixed at slice time.
 */
export async function runBrudAnalyze(input: AnalyzeInput, options: UnderstandOptions = {}): Promise<AnalyzeResult> {
  const now = options.now ?? (() => new Date());
  const target = resolve(input.path);
  const groupSize = input.groupSize ?? DEFAULT_GROUP_SIZE;
  const paths = agentPaths(target);
  const timestamp = now().toISOString();

  if (!Number.isInteger(groupSize) || groupSize < 1) {
    return {
      ok: false,
      target,
      graphPath: '',
      totalNodes: 0,
      totalEdges: 0,
      totalGroups: 0,
      groupSize,
      groupsPath: paths.groupsPath,
      manifestPath: paths.manifestPath,
      error: { code: 'INVALID_GROUP_SIZE', message: 'groupSize must be a positive integer' },
    };
  }

  let graphPath = '';
  try {
    const ensured = await ensureGraph(target, {
      ...(options.run === undefined ? {} : { run: options.run }),
      ...(input.refresh === undefined ? {} : { refresh: input.refresh }),
    });
    graphPath = ensured.path;
    const compressed = compressGraph(await readGraph(ensured.path));
    const groups = chunkNodes(compressed.nodes, compressed.edges, groupSize);

    await mkdir(paths.graphDir, { recursive: true });
    const groupsDocument: GroupsDocument = {
      schemaVersion: SCHEMA_VERSION,
      target,
      groupSize,
      groups,
    };
    await writeJson(paths.groupsPath, groupsDocument);

    const manifest: GraphManifest = {
      schemaVersion: SCHEMA_VERSION,
      target,
      totalNodes: compressed.nodes.length,
      totalEdges: compressed.edges.length,
      totalGroups: groups.length,
      groupSize,
      createdAt: timestamp,
      updatedAt: timestamp,
      groups: groups.map((group) => ({ serial: group.serial, status: UNREAD })),
    };
    await writeJson(paths.manifestPath, manifest);

    return {
      ok: true,
      target,
      graphPath,
      totalNodes: compressed.nodes.length,
      totalEdges: compressed.edges.length,
      totalGroups: groups.length,
      groupSize,
      groupsPath: paths.groupsPath,
      manifestPath: paths.manifestPath,
      graphify: ensured.provision,
    };
  } catch (error: unknown) {
    return {
      ok: false,
      target,
      graphPath,
      totalNodes: 0,
      totalEdges: 0,
      totalGroups: 0,
      groupSize,
      groupsPath: paths.groupsPath,
      manifestPath: paths.manifestPath,
      error: graphError(error),
    };
  }
}

/** What `brud_graph_read` accepts. */
export interface GraphReadInput {
  readonly path: string;
  readonly group: number;
  readonly skip?: boolean;
}

/** What `brud_graph_read` returns. */
export interface GraphReadResult {
  readonly ok: boolean;
  readonly group: number;
  readonly status: GroupStatus;
  readonly totalGroups: number;
  readonly skipped: boolean;
  readonly nodes: readonly CompressedNode[];
  readonly edges: readonly CompressedEdge[];
  readonly manifestPath: string;
  readonly error?: AgentError;
}

/**
 * Serves one group and records it as read, or marks it skipped when `skip` is
 * true. Skipping satisfies the judgment gate without returning the group.
 */
export async function runBrudGraphRead(input: GraphReadInput, options: UnderstandOptions = {}): Promise<GraphReadResult> {
  const now = options.now ?? (() => new Date());
  const target = resolve(input.path);
  const paths = agentPaths(target);
  const manifest = await loadManifest(target);
  const base = {
    group: input.group,
    manifestPath: paths.manifestPath,
    nodes: [] as readonly CompressedNode[],
    edges: [] as readonly CompressedEdge[],
    skipped: input.skip === true,
  };

  if (manifest === undefined) {
    return { ok: false, ...base, status: UNREAD, totalGroups: 0, error: notAnalyzed(target) };
  }

  if (!Number.isInteger(input.group) || input.group < 1 || input.group > manifest.totalGroups) {
    const message = manifest.totalGroups === 0
      ? 'There are no groups. Run brud_analyze first.'
      : `Group ${input.group} out of range. Valid groups: 1..${manifest.totalGroups}.`;
    return { ok: false, ...base, status: UNREAD, totalGroups: manifest.totalGroups, error: { code: 'GROUP_OUT_OF_RANGE', message } };
  }

  const groupsValue = await readJson(paths.groupsPath);
  const groups = isRecord(groupsValue) && Array.isArray(groupsValue.groups)
    ? (groupsValue.groups as GraphGroup[])
    : [];
  const group = groups.find((entry) => entry.serial === input.group);

  if (group === undefined) {
    return {
      ok: false,
      ...base,
      status: UNREAD,
      totalGroups: manifest.totalGroups,
      error: { code: 'GROUP_NOT_FOUND', message: `Group ${input.group} is missing from ${paths.groupsPath}` },
    };
  }

  const status: GroupStatus = input.skip === true ? 'skipped' : 'read';
  const updated: GraphManifest = {
    ...manifest,
    updatedAt: now().toISOString(),
    groups: manifest.groups.map((entry) => (entry.serial === input.group
      ? { serial: entry.serial, status, updatedAt: now().toISOString() }
      : entry)),
  };
  await writeJson(paths.manifestPath, updated);

  return {
    ok: true,
    ...base,
    status,
    totalGroups: manifest.totalGroups,
    nodes: input.skip === true ? [] : group.nodes,
    edges: input.skip === true ? [] : group.edges,
    skipped: input.skip === true,
  };
}

/** One judgment the AI makes about a symbol. */
export interface JudgmentInput {
  readonly operation: string;
  readonly file: string;
  readonly decision: 'expose' | 'internal' | 'skip';
  readonly reason?: string;
}

/** What `brud_judge_save` accepts. */
export interface JudgeSaveInput {
  readonly path: string;
  readonly judgments: readonly JudgmentInput[];
}

/** A judgment persisted with its content hash. */
export interface SavedJudgment {
  readonly operation: string;
  readonly file: string;
  readonly decision: 'expose' | 'internal' | 'skip';
  readonly reason: string;
  readonly hash: string;
}

/** A judgment that could not be saved. */
export interface JudgeRefusal {
  readonly operation: string;
  readonly file: string;
  readonly reason: string;
}

/** What `brud_judge_save` returns. */
export interface JudgeSaveResult {
  readonly ok: boolean;
  readonly saved: number;
  readonly refused: readonly JudgeRefusal[];
  readonly judgmentsPath: string;
  readonly error?: AgentError;
}

function unreadMessage(unread: readonly number[]): string {
  if (unread.length === 1) {
    return `Group ${unread[0]} not read. Read it or confirm the skip is intentional.`;
  }
  return `Groups ${unread.join(', ')} not read. Read them or confirm the skip is intentional.`;
}

function judgmentKey(operation: string, file: string): string {
  return `${file}\u0000${operation}`;
}

/** SHA-256 of the file's bytes, or null when the file is missing or outside the project. */
async function contentHash(target: string, file: string): Promise<string | null> {
  const abs = resolve(target, file);
  const rel = relative(target, abs);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    return null;
  }
  try {
    return createHash('sha256').update(await readFile(abs)).digest('hex');
  } catch {
    return null;
  }
}

/**
 * Saves a batch of judgments, but only once every group has been read or
 * skipped. Refuses with the unread group numbers otherwise.
 */
export async function runBrudJudgeSave(input: JudgeSaveInput, options: UnderstandOptions = {}): Promise<JudgeSaveResult> {
  const now = options.now ?? (() => new Date());
  const target = resolve(input.path);
  const paths = agentPaths(target);
  const manifest = await loadManifest(target);

  if (manifest === undefined) {
    return { ok: false, saved: 0, refused: [], judgmentsPath: paths.judgmentsPath, error: notAnalyzed(target) };
  }

  const unread = manifest.groups.filter((group) => group.status === 'unread').map((group) => group.serial);
  if (unread.length > 0) {
    return {
      ok: false,
      saved: 0,
      refused: [],
      judgmentsPath: paths.judgmentsPath,
      error: { code: 'UNREAD_GROUPS', message: unreadMessage(unread) },
    };
  }

  const existingValue = await readJson(paths.judgmentsPath);
  const existing = isRecord(existingValue) && Array.isArray(existingValue.judgments)
    ? (existingValue.judgments as SavedJudgment[])
    : [];
  const byKey = new Map(existing.map((entry) => [judgmentKey(entry.operation, entry.file), entry]));

  const refused: JudgeRefusal[] = [];
  let saved = 0;

  for (const judgment of input.judgments) {
    const operation = typeof judgment.operation === 'string' ? judgment.operation.trim() : '';
    const file = typeof judgment.file === 'string' ? judgment.file.trim() : '';

    if (operation === '' || file === '') {
      refused.push({ operation, file, reason: 'OPERATION_AND_FILE_REQUIRED' });
      continue;
    }
    if (judgment.decision !== 'expose' && judgment.decision !== 'internal' && judgment.decision !== 'skip') {
      refused.push({ operation, file, reason: 'INVALID_DECISION' });
      continue;
    }

    const hash = await contentHash(target, file);
    if (hash === null) {
      refused.push({ operation, file, reason: 'FILE_NOT_READABLE' });
      continue;
    }

    byKey.set(judgmentKey(operation, file), {
      operation,
      file,
      decision: judgment.decision,
      reason: typeof judgment.reason === 'string' ? judgment.reason : '',
      hash,
    });
    saved += 1;
  }

  const judgments = [...byKey.values()].sort((left, right) => {
    if (left.file !== right.file) {
      return left.file < right.file ? -1 : 1;
    }
    return left.operation < right.operation ? -1 : left.operation > right.operation ? 1 : 0;
  });

  await writeJson(paths.judgmentsPath, {
    schemaVersion: SCHEMA_VERSION,
    target,
    updatedAt: now().toISOString(),
    judgments,
  });

  return { ok: true, saved, refused, judgmentsPath: paths.judgmentsPath };
}
