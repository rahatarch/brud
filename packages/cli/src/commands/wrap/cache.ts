import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { scanUnit } from './astScanner.js';
import { emitParticipant, type EmitOptions } from './emitter.js';
import { applyProfiles } from './profileClassifier.js';
import { mirrorPath, resolveArtifactPath } from './topology.js';
import {
  NIR_VERSION,
  WrapCompileError,
  type CompositionManifest,
  type EmittedArtifact,
  type NormalizedInterfaceRepresentation,
  type ProfileConfig,
  type ProfileTally,
  type CachedOperation,
  type UnitCacheEntry,
  type UnitSource,
} from './types.js';

/** Counts the operations of each profile in a classified unit. */
export function tallyProfiles(nir: NormalizedInterfaceRepresentation): ProfileTally {
  const tally: { D: number; W: number; L: number } = { D: 0, W: 0, L: 0 };

  for (const operation of nir.operations) {
    tally[operation.profile ?? 'D'] += 1;
  }

  return tally;
}

/** The name and profile of every operation in a classified unit. */
function cachedOperations(nir: NormalizedInterfaceRepresentation): CachedOperation[] {
  return nir.operations.map((operation) => ({ name: operation.name, profile: operation.profile ?? 'D' }));
}

/** Domain separation for unit keys, so a key is never confused with another hash. */
const UNIT_KEY_DOMAIN = 'brud.wrap.unit-key.v1';
const DEFAULT_OUTPUT_DIRECTORY = '.participants';
const ACTIVE_POINTER = 'current';
/** The directory under the output root that holds published generations. */
export const GENERATION_DIRECTORY = 'generations';
/** The directory under the output root used to stage a generation before it is published. */
export const STAGING_DIRECTORY = 'staging';

/** A store of cached unit results, keyed by the unit key. */
export interface UnitCache {
  get(key: string): UnitCacheEntry | undefined;
  set(entry: UnitCacheEntry): void;
  delete(key: string): void;
  clear(): void;
  readonly size: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isMetadata(value: unknown): value is UnitCacheEntry['generation'] {
  return isRecord(value)
    && typeof value.nirVersion === 'string'
    && typeof value.frontend === 'string'
    && typeof value.compilerFingerprint === 'string';
}

function isCachedOperations(value: unknown): value is readonly CachedOperation[] {
  return Array.isArray(value)
    && value.every((entry) => isRecord(entry)
      && typeof entry.name === 'string'
      && (entry.profile === 'D' || entry.profile === 'W' || entry.profile === 'L'));
}

function readEntry(text: string): UnitCacheEntry | undefined {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }

  if (!isRecord(parsed)) {
    return undefined;
  }

  const { unitKey, path, artifactPath, contentDigest, artifactDigest, generation, content, operations } = parsed;

  if (
    typeof unitKey !== 'string'
    || typeof path !== 'string'
    || typeof artifactPath !== 'string'
    || typeof contentDigest !== 'string'
    || typeof artifactDigest !== 'string'
    || typeof content !== 'string'
    || !isMetadata(generation)
  ) {
    return undefined;
  }

  return {
    unitKey,
    path,
    artifactPath,
    contentDigest,
    artifactDigest,
    content,
    generation,
    operations: isCachedOperations(operations) ? operations.map((entry) => ({ name: entry.name, profile: entry.profile })) : [],
  };
}

/**
 * A unit cache held in memory and, optionally, on disk. Each entry is a single
 * JSON file named by its unit key; a corrupt or unreadable file is a miss.
 */
export class UnitCacheStore implements UnitCache {
  private readonly entries = new Map<string, UnitCacheEntry>();
  private readonly directory: string | undefined;

  public constructor(directory?: string) {
    this.directory = directory === undefined ? undefined : resolve(directory);

    if (this.directory !== undefined) {
      mkdirSync(this.directory, { recursive: true });
    }
  }

  public get(key: string): UnitCacheEntry | undefined {
    const cached = this.entries.get(key);

    if (cached !== undefined) {
      return cached;
    }

    if (this.directory === undefined) {
      return undefined;
    }

    const file = join(this.directory, `${key}.json`);

    if (!existsSync(file)) {
      return undefined;
    }

    const entry = readEntry(readFileSync(file, 'utf8'));

    if (entry !== undefined) {
      this.entries.set(key, entry);
    }

    return entry;
  }

  public set(entry: UnitCacheEntry): void {
    this.entries.set(entry.unitKey, entry);

    if (this.directory !== undefined) {
      writeFileSync(join(this.directory, `${entry.unitKey}.json`), JSON.stringify(entry), 'utf8');
    }
  }

  public delete(key: string): void {
    this.entries.delete(key);

    if (this.directory !== undefined) {
      rmSync(join(this.directory, `${key}.json`), { force: true });
    }
  }

  public clear(): void {
    this.entries.clear();

    if (this.directory !== undefined && existsSync(this.directory)) {
      for (const name of readdirSync(this.directory)) {
        if (name.endsWith('.json')) {
          rmSync(join(this.directory, name), { force: true });
        }
      }
    }
  }

  public get size(): number {
    return this.entries.size;
  }
}

/** Creates a unit cache, in memory or backed by a directory. */
export function createUnitCache(directory?: string): UnitCache {
  return new UnitCacheStore(directory);
}

/** The SHA-256 hex digest of a string. */
export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function lengthPrefix(value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length, 0);

  return Buffer.concat([length, bytes]);
}

/**
 * The content-addressed unit key: a hash of the normalized path, the content
 * digest, and the compiler fingerprint, each length-prefixed so the
 * concatenation is unambiguous.
 */
export function unitKey(path: string, contentDigest: string, fingerprint: string): string {
  return createHash('sha256')
    .update(Buffer.from(UNIT_KEY_DOMAIN, 'utf8'))
    .update(lengthPrefix(path))
    .update(lengthPrefix(contentDigest))
    .update(lengthPrefix(fingerprint))
    .digest('hex');
}

/** What a compiler fingerprint depends on. */
export interface FingerprintInput {
  readonly outputDirectory?: string;
  readonly setupHooks?: readonly string[];
}

/** A digest of the compiler version, the parser version, and the emission options. */
export function compilerFingerprint(input: FingerprintInput = {}): string {
  return sha256([
    `nir=${NIR_VERSION}`,
    `parser=typescript-${ts.version}`,
    'emitter=js-transpile',
    `output=${input.outputDirectory ?? DEFAULT_OUTPUT_DIRECTORY}`,
    `hooks=${(input.setupHooks ?? []).join(',')}`,
  ].join('\n'));
}

/** The unit compiler steps, injectable so tests can observe and break them. */
export interface CompilerDeps {
  readonly scan: (unit: UnitSource) => NormalizedInterfaceRepresentation;
  readonly emit: (nir: NormalizedInterfaceRepresentation, options: EmitOptions) => EmittedArtifact;
}

const DEFAULT_DEPS: CompilerDeps = {
  scan: (unit) => scanUnit(unit),
  emit: (nir, options) => emitParticipant(nir, options),
};

/** One request to compile a unit set into a generation, without touching the disk. */
export interface CompileRequest {
  readonly units: readonly UnitSource[];
  readonly cache: UnitCache;
  readonly outputDirectory?: string;
  readonly profileConfig?: ProfileConfig;
  readonly setupHooks?: readonly string[];
  readonly force?: boolean;
  readonly deps?: Partial<CompilerDeps>;
  /** Supplies the true import path when the output sits outside the host root. */
  readonly importFrom?: EmitOptions['importFrom'];
}

/** One compiled unit in a generation. */
export interface CompiledUnit {
  readonly path: string;
  readonly artifactPath: string;
  readonly content: string;
  readonly cached: boolean;
  readonly unitKey: string;
  readonly operations: readonly CachedOperation[];
}

/** Counts and pruned paths for one compile run. */
export interface CompileStats {
  readonly hits: number;
  readonly compiled: number;
  readonly omitted: number;
}

/** A complete, validated set of artifacts and its composition manifest. */
export interface Generation {
  readonly generationId: string;
  readonly units: readonly CompiledUnit[];
  readonly manifest: CompositionManifest;
  readonly stats: CompileStats;
}

function byPath(left: { readonly path: string }, right: { readonly path: string }): number {
  return left.path < right.path ? -1 : left.path > right.path ? 1 : 0;
}

/**
 * A stable identifier for a generation, derived from the set of artifact paths it
 * publishes and nothing else. Content is deliberately excluded: each unit already
 * has its own content digest and cache key, and including content here would make
 * a one-file edit produce a new generation id, relocate every sibling artifact and
 * cause the previous generation to be retired.
 */
export function generationId(units: readonly { readonly artifactPath: string }[]): string {
  const parts = units
    .map((unit) => unit.artifactPath)
    .sort();

  return sha256(parts.join('\n')).slice(0, 16);
}

/** The generation id a unit path set will publish to, before any unit is compiled. */
export function generationIdForPaths(unitPaths: readonly string[]): string {
  return generationId(unitPaths.map((path) => mirrorPath(path)));
}

function isCacheHit(entry: UnitCacheEntry | undefined, unit: UnitSource, contentDigest: string): entry is UnitCacheEntry {
  return entry !== undefined
    && entry.path === unit.path
    && entry.contentDigest === contentDigest
    && entry.artifactDigest === sha256(entry.content);
}

/**
 * Compiles a unit set into a generation. A cached unit is reused only when its
 * stored bytes match the stored artifact digest, so corrupted bytes are
 * recompiled rather than trusted. A forced run ignores every cache read but
 * keeps the existing entries, so a failed forced run does not empty the cache.
 */
export function compileUnits(request: CompileRequest): Generation {
  const deps: CompilerDeps = { ...DEFAULT_DEPS, ...request.deps };
  const fingerprint = compilerFingerprint({
    ...(request.outputDirectory === undefined ? {} : { outputDirectory: request.outputDirectory }),
    ...(request.setupHooks === undefined ? {} : { setupHooks: request.setupHooks }),
  });
  const emitOptions: EmitOptions = {
    ...(request.outputDirectory === undefined ? {} : { outputDirectory: request.outputDirectory }),
    ...(request.setupHooks === undefined ? {} : { setupHooks: request.setupHooks }),
    ...(request.importFrom === undefined ? {} : { importFrom: request.importFrom }),
  };

  const units: CompiledUnit[] = [];
  let hits = 0;
  let compiled = 0;
  let omitted = 0;

  for (const unit of [...request.units].sort(byPath)) {
    const contentDigest = sha256(unit.text);
    const key = unitKey(unit.path, contentDigest, fingerprint);

    if (request.force !== true) {
      const entry = request.cache.get(key);

      if (isCacheHit(entry, unit, contentDigest)) {
        units.push({
          path: unit.path,
          artifactPath: entry.artifactPath,
          content: entry.content,
          cached: true,
          unitKey: key,
          operations: entry.operations,
        });
        hits += 1;
        continue;
      }
    }

    const scanned = deps.scan(unit);

    if (scanned.parseStatus === 'unparseable') {
      omitted += 1;
      continue;
    }

    const classified = applyProfiles(scanned, request.profileConfig ?? {});
    const artifact = deps.emit(classified, emitOptions);
    const artifactDigest = sha256(artifact.content);
    const operations = cachedOperations(classified);

    request.cache.set({
      unitKey: key,
      path: unit.path,
      artifactPath: artifact.path,
      contentDigest,
      artifactDigest,
      generation: classified.generation,
      content: artifact.content,
      operations,
    });

    units.push({ path: unit.path, artifactPath: artifact.path, content: artifact.content, cached: false, unitKey: key, operations });
    compiled += 1;
  }

  return {
    generationId: generationId(units),
    units,
    manifest: { services: units.map((unit) => ({ path: unit.artifactPath })) },
    stats: { hits, compiled, omitted },
  };
}

/** A request to compile and publish a generation to a root directory. */
export interface PublishRequest extends CompileRequest {
  /** The directory holding the active generation, the staging area and the cache. */
  readonly root: string;
}

/** The outcome of publishing a generation. */
export interface PublishResult {
  readonly generationId: string;
  readonly directory: string;
  readonly units: readonly CompiledUnit[];
  readonly manifest: CompositionManifest;
  readonly stats: CompileStats;
  readonly pruned: readonly string[];
  readonly previousGeneration: string | undefined;
}

function readManifestFile(file: string): CompositionManifest | undefined {
  if (!existsSync(file)) {
    return undefined;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.services)) {
    return undefined;
  }

  const services = parsed.services.flatMap((entry: unknown): { path: string }[] =>
    isRecord(entry) && typeof entry.path === 'string' ? [{ path: entry.path }] : [],
  );

  return { services };
}

/** Reads the generation id the active pointer names, or `undefined` when none is published. */
export function readActiveGeneration(root: string): string | undefined {
  const file = join(resolve(root), ACTIVE_POINTER);

  if (!existsSync(file)) {
    return undefined;
  }

  const value = readFileSync(file, 'utf8').trim();

  return value === '' ? undefined : value;
}

/** Reads the composition manifest of the active generation, or `undefined` when none is published. */
export function readActiveManifest(root: string): CompositionManifest | undefined {
  const id = readActiveGeneration(root);

  return id === undefined ? undefined : readManifestFile(join(resolve(root), GENERATION_DIRECTORY, id, 'manifest.json'));
}

function fail(message: string, paths: readonly string[] = []): WrapCompileError {
  return new WrapCompileError('WRAP_PUBLICATION_FAILED', message, paths);
}

function validateGeneration(generation: Generation): void {
  const seen = new Set<string>();

  for (const service of generation.manifest.services) {
    if (seen.has(service.path)) {
      throw fail(`two artifacts claim the same path: ${service.path}`, [service.path]);
    }

    seen.add(service.path);
  }

  if (generation.manifest.services.length !== generation.units.length) {
    throw fail('the composition manifest does not account for every compiled unit');
  }

  for (const unit of generation.units) {
    if (!seen.has(unit.artifactPath)) {
      throw fail(`the composition manifest omits the artifact of ${unit.path}`, [unit.path]);
    }
  }
}

function validateStaged(directory: string, generation: Generation): void {
  const manifest = readManifestFile(join(directory, 'manifest.json'));

  if (manifest === undefined || manifest.services.length !== generation.units.length) {
    throw fail('the staged composition manifest does not reconcile with the staged artifacts');
  }

  for (const service of manifest.services) {
    const file = resolveArtifactPath(directory, service.path);

    if (!existsSync(file)) {
      throw fail(`a staged artifact is missing: ${service.path}`, [service.path]);
    }
  }
}

/**
 * Clears abandoned staging directories and retires generations older than the
 * active one and its immediate predecessor. Keeping the previous generation
 * lets a reader that resolved the active pointer just before a swap finish
 * reading the generation it observed.
 */
function retireGenerations(root: string, activeId: string, previousId: string | undefined): void {
  const stagingDirectory = join(root, STAGING_DIRECTORY);

  if (existsSync(stagingDirectory)) {
    for (const name of readdirSync(stagingDirectory)) {
      rmSync(join(stagingDirectory, name), { recursive: true, force: true });
    }
  }

  const generationsDirectory = join(root, GENERATION_DIRECTORY);

  if (!existsSync(generationsDirectory)) {
    return;
  }

  for (const name of readdirSync(generationsDirectory)) {
    if (name !== activeId && name !== previousId) {
      rmSync(join(generationsDirectory, name), { recursive: true, force: true });
    }
  }
}

/**
 * Compiles a unit set, then publishes it as a generation. The generation is
 * built in an isolated staging directory and validated there; only a validated
 * generation is moved into place and named by the active pointer, which is
 * replaced in one atomic rename. A failure before that swap leaves the previous
 * generation untouched and its staging discarded.
 */
export function compileAndPublish(request: PublishRequest): PublishResult {
  const root = resolve(request.root);
  const generation = compileUnits(request);

  validateGeneration(generation);

  const id = generation.generationId;
  const stagingDirectory = join(root, STAGING_DIRECTORY, id);
  const generationDirectory = join(root, GENERATION_DIRECTORY, id);
  const pointer = join(root, ACTIVE_POINTER);
  const previousGeneration = readActiveGeneration(root);
  const previousManifest = previousGeneration === undefined
    ? undefined
    : readManifestFile(join(root, GENERATION_DIRECTORY, previousGeneration, 'manifest.json'));

  rmSync(stagingDirectory, { recursive: true, force: true });
  mkdirSync(stagingDirectory, { recursive: true });

  try {
    for (const unit of generation.units) {
      const target = resolveArtifactPath(stagingDirectory, unit.artifactPath);

      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, unit.content, 'utf8');
    }

    writeFileSync(join(stagingDirectory, 'manifest.json'), `${JSON.stringify(generation.manifest, null, 2)}\n`, 'utf8');
    validateStaged(stagingDirectory, generation);

    rmSync(generationDirectory, { recursive: true, force: true });
    mkdirSync(dirname(generationDirectory), { recursive: true });
    renameSync(stagingDirectory, generationDirectory);
  } catch (error) {
    rmSync(stagingDirectory, { recursive: true, force: true });

    throw error instanceof WrapCompileError ? error : fail(error instanceof Error ? error.message : String(error));
  }

  mkdirSync(root, { recursive: true });
  const temporaryPointer = `${pointer}.tmp`;
  writeFileSync(temporaryPointer, `${id}\n`, 'utf8');
  renameSync(temporaryPointer, pointer);

  retireGenerations(root, id, previousGeneration);

  const activePaths = new Set(generation.manifest.services.map((service) => service.path));
  const pruned = previousManifest === undefined
    ? []
    : previousManifest.services.map((service) => service.path).filter((path) => !activePaths.has(path)).sort();

  return {
    generationId: id,
    directory: generationDirectory,
    units: generation.units,
    manifest: generation.manifest,
    stats: generation.stats,
    pruned,
    previousGeneration,
  };
}
