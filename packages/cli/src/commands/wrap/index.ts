import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { flagOn, flagText, type ParsedArgs } from '../../core/args.js';
import type { Io } from '../../core/io.js';
import { findPackageRoot } from '../../core/project.js';
import { hardcoreModulePaths } from '../../composition/load.js';
import { printData, type Style } from '../../core/report.js';
import { compileUnits, createUnitCache, type CompiledUnit } from './cache.js';
import { discoverSources } from './discover.js';
import { kindName } from './emitter.js';
import { renderMcpConfig, synthesizeMcpConfig, type McpOperation } from './mcp.js';
import { resolveArtifactPath } from './topology.js';
import type { ProfileTally, UnitSource } from './types.js';

/** Flags `brud wrap` accepts beyond the global ones. */
export const WRAP_FLAGS = { boolean: ['mcp', 'force', 'dry-run'], value: ['out', 'config'] } as const;

const DEFAULT_OUT = 'brudos';
const DEFAULT_CONFIG = 'brud.config.json';
const CACHE_DIRECTORY = '.brud/wrap-cache';
const STAGING_DIRECTORY = '.brud/wrap-staging';

/** The paths a wrap run reads and writes. */
export interface WrapPaths {
  readonly target: string;
  /** Where generated participants are written, relative to the target root. */
  readonly out: string;
  /** The composition file to create or reconcile, relative to the target root. */
  readonly config: string;
  /** The MCP config to write when `--mcp` is given, beside the composition. */
  readonly mcp: string;
  readonly cache: string;
  readonly staging: string;
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}

/** Resolves the absolute paths a run uses from the target and flags. */
export function resolvePaths(cwd: string, target: string, out: string, config: string): WrapPaths {
  const root = resolve(cwd, target);
  const configPath = toPosix(relative(root, resolve(root, config)));

  return {
    target: root,
    out: toPosix(relative(root, resolve(root, out))),
    config: configPath,
    mcp: toPosix(join(dirname(configPath), 'brud.mcp.json')),
    cache: join(root, CACHE_DIRECTORY),
    staging: join(root, STAGING_DIRECTORY),
  };
}

/**
 * The composition text: the kernel's hardcore modules, then one entry per
 * generated participant. A generated participant wraps the project's own source
 * and is declared official, the same way `brud init` declares a project's own
 * participant: the kernel runs native modules only when they are declared
 * official, and this code is the operator's own, not a third-party package.
 */
export function compositionText(hardcore: readonly string[], artifacts: readonly CompiledUnit[]): string {
  const services = [
    ...hardcore.map((path) => ({ path, official: true })),
    ...[...artifacts]
      .sort((left, right) => (left.artifactPath < right.artifactPath ? -1 : left.artifactPath > right.artifactPath ? 1 : 0))
      .map((unit) => ({ path: `./${unit.artifactPath}`, official: true })),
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

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Strips the output directory prefix from an artifact path, which is stored relative to the target root. */
function pathWithinOutput(artifactPath: string, outputDirectory: string): string {
  const prefix = `${outputDirectory.replace(/^\/+|\/+$/gu, '')}/`;

  return artifactPath.startsWith(prefix) ? artifactPath.slice(prefix.length) : artifactPath;
}

/**
 * Writes generated artifacts into a fresh staging directory that becomes the
 * output tree, then swaps it into place. Artifact paths are stored relative to
 * the target root and already include the output directory, so each is written
 * relative to the output root here.
 */
function publishMirror(paths: WrapPaths, units: readonly CompiledUnit[]): void {
  rmSync(paths.staging, { recursive: true, force: true });
  mkdirSync(paths.staging, { recursive: true });

  try {
    for (const unit of units) {
      const relativePath = pathWithinOutput(unit.artifactPath, paths.out);
      const target = resolveArtifactPath(paths.staging, relativePath);

      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, unit.content, 'utf8');
    }
  } catch (error) {
    rmSync(paths.staging, { recursive: true, force: true });
    throw error;
  }

  const output = join(paths.target, paths.out);
  const retired = `${output}.previous`;

  rmSync(retired, { recursive: true, force: true });

  if (isDirectory(output)) {
    renameSync(output, retired);
  }

  mkdirSync(dirname(output), { recursive: true });
  renameSync(paths.staging, output);
  rmSync(retired, { recursive: true, force: true });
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

function previousGeneratedPaths(configPath: string): string[] {
  try {
    const raw = JSON.parse(readFileSync(configPath, 'utf8')) as unknown;

    if (raw === null || typeof raw !== 'object' || !Array.isArray((raw as { services?: unknown }).services)) {
      return [];
    }

    return (raw as { services: { path?: unknown }[] }).services.flatMap((entry) =>
      typeof entry.path === 'string' && entry.path.startsWith('./') ? [entry.path] : [],
    );
  } catch {
    return [];
  }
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

  const paths = resolvePaths(io.cwd, target, out, config);
  const sources: UnitSource[] = discoverSources(paths.target, { skipDirectories: [paths.out] });
  const cache = createUnitCache(paths.cache);
  const generation = compileUnits({
    units: sources,
    cache,
    outputDirectory: paths.out,
    ...(force ? { force: true } : {}),
  });

  const profiles = summarizeProfiles(generation.units);
  const generatedPaths = new Set(generation.units.map((unit) => `./${unit.artifactPath}`));
  const pruned = previousGeneratedPaths(join(paths.target, paths.config)).filter((path) => !generatedPaths.has(path)).length;

  if (!dryRun) {
    publishMirror(paths, generation.units);
    writeFileSync(join(paths.target, paths.config), compositionText(hardcoreFor(paths.target), generation.units), 'utf8');

    if (wantsMcp) {
      writeFileSync(join(paths.target, paths.mcp), renderMcpConfig(synthesizeMcpConfig(mcpOperations(generation.units))), 'utf8');
    }
  }

  const summary: WrapSummary = {
    target: paths.target,
    output: paths.out,
    config: paths.config,
    mcp: wantsMcp ? paths.mcp : undefined,
    scanned: sources.length,
    hits: generation.stats.hits,
    compiled: generation.stats.compiled,
    omitted: generation.stats.omitted,
    pruned,
    profiles,
    durationMs: Math.round(performance.now() - started),
    dryRun,
  };

  printData(io, style, summary, () => humanSummary(summary));

  return 0;
}
