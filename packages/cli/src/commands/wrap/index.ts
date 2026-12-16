import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { flagOn, flagText, type ParsedArgs } from '../../core/args.js';
import type { Io } from '../../core/io.js';
import { findPackageRoot } from '../../core/project.js';
import { hardcoreModulePaths } from '../../composition/load.js';
import { printData, type Style } from '../../core/report.js';
import { compileAndPublish, compileUnits, createUnitCache, GENERATION_DIRECTORY, generationIdForPaths, type CompileStats, type CompiledUnit, type Generation, type PublishResult } from './cache.js';
import { curateOperations, type CuratedEntry, type CuratedOperation } from './curator.js';
import { discoverSources } from './discover.js';
import { kindName } from './emitter.js';
import { ensureGraphify, readGodNodes } from './graphifyBridge.js';
import { renderMcpConfig, riskFor, synthesizeMcpConfig, type McpConfig, type RiskLevel, type McpOperation } from './mcp.js';
import type { ProfileTally, UnitSource } from './types.js';

/** Flags `brud wrap` accepts beyond the global ones. */
export const WRAP_FLAGS = { boolean: ['mcp', 'force', 'dry-run', 'curate'], value: ['out', 'config', 'add-tool', 'allow-list'] } as const;

const DEFAULT_OUT = 'brudos';
const DEFAULT_CONFIG = 'brud.config.json';
const DEFAULT_CURATE_FILE = 'brud-curate.json';
const CACHE_DIRECTORY = '.brud/wrap-cache';

/** The absolute directory an output-root-relative artifact path lives in for a published generation. */
function generatedRoot(outputDir: string, generationId: string): string {
  return join(outputDir, GENERATION_DIRECTORY, generationId);
}

/** The paths a wrap run reads and writes. All output paths are absolute and rooted at the cwd. */
export interface WrapPaths {
  /** The source directory being wrapped (absolute). */
  readonly target: string;
  /** Where generated participants are written (absolute). */
  readonly outputDir: string;
  /** The composition file to create or reconcile (absolute). */
  readonly configFile: string;
  /** The MCP config to write when `--mcp` is given, beside the composition (absolute). */
  readonly mcpFile: string;
  /** The incremental cache directory (absolute, inside the target). */
  readonly cache: string;
  /** Directories to skip while discovering, so generated output is never re-wrapped. */
  readonly outputSkip: readonly string[];
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}

/**
 * Resolves the absolute paths a run uses. Output paths (`--out`, `--config`) resolve
 * against the cwd, so `brud wrap /repo/packages` writes beside where the command was
 * run, never inside the source tree. The graph cache stays inside the target so the
 * user can refresh it with `graphify update .` in the project.
 */
export function resolvePaths(cwd: string, target: string, out: string, config: string): WrapPaths {
  const root = resolve(cwd, target);
  const outputDir = resolve(cwd, out);
  const configFile = resolve(cwd, config);
  const outputInsideTarget = isInside(root, outputDir);

  return {
    target: root,
    outputDir,
    configFile,
    mcpFile: join(dirname(configFile), 'brud.mcp.json'),
    cache: join(root, CACHE_DIRECTORY),
    outputSkip: outputInsideTarget ? [basename(outputDir)] : [],
  };
}

/** True when `candidate` is `root` or lies under it, using the platform separator. */
function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);

  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/** The import path from one file to another, `/`-joined and relative. */
function relativeSpecifier(fromFile: string, toFile: string): string {
  const specifier = toPosix(relative(dirname(fromFile), toFile));

  return specifier.startsWith('.') ? specifier : `./${specifier}`;
}

/**
 * The composition text: the kernel's hardcore modules, then one entry per
 * generated participant, addressed from the composition file's directory so the
 * composition works wherever it is written. A generated participant wraps the
 * project's own source and is declared official, the same way `brud init` declares
 * a project's own participant: the kernel runs native modules only when they are
 * declared official, and this code is the operator's own.
 */
export function compositionText(hardcore: readonly string[], artifacts: readonly CompiledUnit[], configDir: string, outputDir: string): string {
  const services = [
    ...hardcore.map((path) => ({ path, official: true })),
    ...[...artifacts]
      .sort((left, right) => (left.artifactPath < right.artifactPath ? -1 : left.artifactPath > right.artifactPath ? 1 : 0))
      .map((unit) => ({ path: toPosix(relative(configDir, join(outputDir, unit.artifactPath))).replace(/^(?!\.)/u, './'), official: true })),
  ];

  return `${JSON.stringify({ services }, null, 2)}\n`;
}

/** The MCP operations a run exposes: one per unit operation, keyed by the unit's kind word. */
export function mcpOperations(units: readonly CompiledUnit[]): McpOperation[] {
  return units.flatMap((unit) => {
    const kind = kindName(unit.path);

    return unit.operations.map((operation) => ({ kind, name: operation.name, profile: operation.profile }));
  });
}

/** The profile counts across a run. */
export function summarizeProfiles(units: readonly CompiledUnit[]): ProfileTally {
  const tally: { D: number; W: number; L: number } = { D: 0, W: 0, L: 0 };

  for (const unit of units) {
    for (const operation of unit.operations) {
      tally[operation.profile] += 1;
    }
  }

  return tally;
}

function hardcoreFor(root: string): string[] {
  const kernelRoot = findPackageRoot('@brud/kernel', root);

  return kernelRoot === undefined ? [] : [...hardcoreModulePaths(kernelRoot)];
}

/** A high-level report of one wrap run. */
export interface WrapSummary {
  readonly target: string;
  readonly output: string;
  readonly config: string;
  readonly mcp: string | undefined;
  readonly scanned: number;
  readonly hits: number;
  readonly compiled: number;
  readonly omitted: number;
  readonly pruned: number;
  readonly profiles: ProfileTally;
  readonly durationMs: number;
  readonly dryRun: boolean;
}

/** Every operation in a run, flattened with its kind, unit path and profile. */
export function curatedFrom(units: readonly CompiledUnit[]): CuratedOperation[] {
  return units.flatMap((unit) => {
    const kind = kindName(unit.path);

    return unit.operations.map((operation) => ({ name: operation.name, kind, path: unit.path, profile: operation.profile }));
  });
}

function humanSummary(summary: WrapSummary): string {
  const { profiles } = summary;
  const lines = [
    `${summary.dryRun ? 'Would wrap' : 'Wrapped'} ${String(summary.scanned)} unit(s) from ${summary.target}`,
    `  cache: ${String(summary.hits)} hit(s), ${String(summary.compiled)} compiled, ${String(summary.omitted)} omitted`,
    `  profiles: ${String(profiles.D)} direct, ${String(profiles.W)} web, ${String(profiles.L)} lifecycle`,
    `  output: ${summary.output}`,
    `  composition: ${summary.config}`,
  ];

  if (summary.mcp !== undefined) {
    lines.push(`  mcp: ${summary.mcp}`);
  }

  lines.push(`  ${summary.dryRun ? 'would prune' : 'pruned'} ${String(summary.pruned)} orphan(s)`);
  lines.push(`  ${String(summary.durationMs)} ms`);

  return `${lines.join('\n')}\n`;
}

/** Reads an existing `brud.mcp.json`, or `undefined` when it is missing or malformed. */
function readMcpConfigFile(path: string): McpConfig | undefined {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;

    if (raw === null || typeof raw !== 'object') {
      return undefined;
    }

    const risk: Record<string, RiskLevel> = {};
    const source = (raw as { risk?: unknown }).risk;

    if (source !== null && typeof source === 'object') {
      for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
        if (value === 'allow' || value === 'ask' || value === 'block') {
          risk[key] = value;
        }
      }
    }

    const defaultRisk = (raw as { defaultRisk?: unknown }).defaultRisk;

    return { risk, defaultRisk: defaultRisk === 'allow' || defaultRisk === 'block' ? defaultRisk : 'ask' };
  } catch {
    return undefined;
  }
}

/** Appends `operation` to an MCP risk map at the safe default for its name, preserving existing entries. */
export function withAddedTool(config: McpConfig, operation: string): McpConfig {
  return {
    risk: { ...config.risk, [operation]: riskFor({ kind: '', name: operation, profile: 'D' }) },
    defaultRisk: config.defaultRisk,
  };
}

/**
 * The risk-map key for an `--add-tool` argument. `kind.operation` is used as written;
 * a bare name is resolved to its kind from the curated manifest when possible, and
 * otherwise keyed with a leading wildcard so it matches any kind.
 */
export function addToolKey(request: string, curated: readonly CuratedEntry[]): string {
  if (request.includes('.')) {
    return request;
  }

  const match = curated.find((entry) => entry.name === request || entry.name.slice(entry.name.lastIndexOf('.') + 1) === request);

  return match === undefined ? `*.${request}` : `${match.kind}.${match.name}`;
}

function readCuratedFile(path: string): CuratedEntry[] {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;

    if (raw === null || typeof raw !== 'object' || !Array.isArray((raw as { operations?: unknown }).operations)) {
      return [];
    }

    return (raw as { operations: CuratedEntry[] }).operations;
  } catch {
    return [];
  }
}

/**
 * Reads an allow-list file: either a curation manifest with an `operations`
 * array (each entry kept unless it sets `selected: false`), or a plain array of
 * `kind.operation` strings. Returns the selected keys, or `undefined` when the
 * file cannot be read so the caller keeps the full config.
 */
export function readAllowList(path: string): string[] | undefined {
  let raw: unknown;

  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }

  if (Array.isArray(raw)) {
    return raw.filter((entry): entry is string => typeof entry === 'string');
  }

  if (raw !== null && typeof raw === 'object' && Array.isArray((raw as { operations?: unknown }).operations)) {
    const operations = (raw as { operations: unknown[] }).operations;
    const keys: string[] = [];

    for (const entry of operations) {
      if (entry !== null && typeof entry === 'object') {
        const { kind, name, selected } = entry as { kind?: unknown; name?: unknown; selected?: unknown };

        if (selected !== false && typeof kind === 'string' && typeof name === 'string') {
          keys.push(`${kind}.${name}`);
        }
      }
    }

    return keys;
  }

  return undefined;
}

/** Narrows an MCP config to the allow-listed operations, preserving their risk levels. */
export function applyAllowList(config: McpConfig, keys: readonly string[]): McpConfig {
  const allowed = new Set(keys);
  const risk: Record<string, RiskLevel> = {};

  for (const key of keys) {
    risk[key] = config.risk[key] ?? riskFor({ kind: '', name: key, profile: 'D' });
  }

  return { risk: Object.fromEntries(Object.entries(risk).sort(([a], [b]) => (a < b ? -1 : 1))) as Record<string, RiskLevel>, defaultRisk: allowed.size > 0 ? 'block' : config.defaultRisk };
}

/** The written curation manifest: a compact list an agent can review and trim. */
export interface CurationManifest {
  readonly target: string;
  readonly total: number;
  readonly curated: number;
  readonly source: 'graph' | 'heuristic';
  readonly operations: readonly CuratedEntry[];
}

/** The instructions printed after `--curate`, telling an agent what to do next. */
export function curationInstructions(manifestPath: string, count: number): string {
  return [
    `Curated ${String(count)} operation(s) to ${manifestPath}.`,
    'Review this list and select 25-30 operations. Then run:',
    `  brud wrap --mcp --allow-list ${manifestPath}`,
    'To add one operation later without recomputing curation:',
    '  brud wrap --add-tool <kind.operation>',
  ].join('\n');
}

/**
 * `brud wrap <target> [options]`: compiles a source tree into BrudOS
 * participants and a composition, reusing an incremental cache. The whole
 * pipeline runs in order and the generated tree is published by swapping a
 * staging directory into place, so a failed run leaves the previous output.
 */
export async function runWrap(io: Io, style: Style, args: ParsedArgs): Promise<number> {
  const started = performance.now();
  const target = args.positionals[0] ?? '.';
  const out = flagText(args, 'out') ?? DEFAULT_OUT;
  const config = flagText(args, 'config') ?? DEFAULT_CONFIG;
  const dryRun = flagOn(args, 'dry-run');
  const force = flagOn(args, 'force');
  const wantsMcp = flagOn(args, 'mcp');
  const wantsCurate = flagOn(args, 'curate');
  const addTool = flagText(args, 'add-tool');

  const paths = resolvePaths(io.cwd, target, out, config);
  const curatedPath = join(dirname(paths.configFile), DEFAULT_CURATE_FILE);

  // `--add-tool` appends to an existing MCP config without recompiling the tree.
  if (addTool !== undefined) {
    return addToolToMcp(io, style, paths, curatedPath, addTool);
  }

  const sources: UnitSource[] = discoverSources(paths.target, { skipDirectories: paths.outputSkip });
  const cache = createUnitCache(paths.cache);

  // A published artifact lives two levels below the output root, inside its generation.
  // The id derives from the unit path set alone, so it is known before emission, which
  // lets each artifact's import specifier be computed from its real depth.
  const publicationRoot = dryRun
    ? paths.outputDir
    : generatedRoot(paths.outputDir, generationIdForPaths(sources.map((source) => source.path)));

  const importFrom = (sourcePath: string, artifactPath: string): string =>
    relativeSpecifier(join(publicationRoot, artifactPath), join(paths.target, sourcePath)).replace(/\.ts$/u, '.js');

  const request = {
    units: sources,
    cache,
    outputDirectory: '',
    importFrom,
    ...(force ? { force: true } : {}),
  };

  const compiled: Generation | PublishResult = dryRun ? compileUnits(request) : compileAndPublish({ ...request, root: paths.outputDir });
  const profiles = summarizeProfiles(compiled.units);
  const pruned = 'pruned' in compiled ? (compiled as PublishResult).pruned.length : 0;
  const artifactRoot = dryRun ? paths.outputDir : generatedRoot(paths.outputDir, compiled.generationId);

  if (!dryRun) {
    writeFileSync(
      paths.configFile,
      compositionText(hardcoreFor(paths.target), compiled.units, dirname(paths.configFile), artifactRoot),
      'utf8',
    );

    if (wantsMcp) {
      const full = synthesizeMcpConfig(mcpOperations(compiled.units));
      const allowListPath = flagText(args, 'allow-list');
      const allowed = allowListPath === undefined ? undefined : readAllowList(resolve(io.cwd, allowListPath));
      const mcp = allowed === undefined ? full : applyAllowList(full, allowed);

      writeFileSync(paths.mcpFile, renderMcpConfig(mcp), 'utf8');
    }
  }

  if (wantsCurate) {
    const bridge = ensureGraphify(paths.target);
    const godNodes = bridge.hubs === null ? [] : readGodNodes(paths.target);
    const graph = bridge.hubs === null ? null : { ...bridge.hubs, godNodes };
    const curated = curateOperations(curatedFrom(compiled.units), graph);
    const manifest: CurationManifest = {
      target: paths.target,
      total: curatedFrom(compiled.units).length,
      curated: curated.length,
      source: bridge.hubs === null ? 'heuristic' : 'graph',
      operations: curated,
    };

    if (!dryRun) {
      writeFileSync(curatedPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    }

    const curatedRelative = toPosix(relative(io.cwd, curatedPath));
    const report = {
      ...summaryOf(paths, sources.length, compiled, pruned, profiles, started, dryRun, wantsMcp),
      curated: curated.length,
      curatedSource: manifest.source,
      curatedFile: curatedRelative,
      diagnostics: bridge.diagnostics,
    };

    printData(io, style, report, () => `${humanSummary(report)}\n${curationInstructions(curatedRelative, curated.length)}\n`);

    return 0;
  }

  const summary = summaryOf(paths, sources.length, compiled, pruned, profiles, started, dryRun, wantsMcp);

  printData(io, style, summary, () => humanSummary(summary));

  return 0;
}

/** Appends one operation to an existing `brud.mcp.json`, preserving everything already there. */
function addToolToMcp(io: Io, style: Style, paths: WrapPaths, curatedPath: string, request: string): number {
  const existing = readMcpConfigFile(paths.mcpFile) ?? { risk: {}, defaultRisk: 'ask' as const };
  const key = addToolKey(request, readCuratedFile(curatedPath));
  const updated = withAddedTool(existing, key);

  writeFileSync(paths.mcpFile, renderMcpConfig(updated), 'utf8');
  printData(
    io,
    style,
    { mcp: paths.mcpFile, added: key, risk: updated.risk[key] },
    () => `Added ${key} to ${paths.mcpFile} (risk: ${updated.risk[key] ?? 'ask'})\n`,
  );

  return 0;
}

function summaryOf(
  paths: WrapPaths,
  scanned: number,
  generation: { readonly units: readonly CompiledUnit[]; readonly stats: CompileStats },
  pruned: number,
  profiles: ProfileTally,
  started: number,
  dryRun: boolean,
  wantsMcp: boolean,
): WrapSummary {
  return {
    target: paths.target,
    output: paths.outputDir,
    config: paths.configFile,
    mcp: wantsMcp ? paths.mcpFile : undefined,
    scanned,
    hits: generation.stats.hits,
    compiled: generation.stats.compiled,
    omitted: generation.stats.omitted,
    pruned,
    profiles,
    durationMs: Math.round(performance.now() - started),
    dryRun,
  };
}
