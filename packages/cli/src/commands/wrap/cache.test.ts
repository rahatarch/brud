import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { scanUnit } from './astScanner.js';
import {
  compileAndPublish,
  compileUnits,
  compilerFingerprint,
  createUnitCache,
  readActiveGeneration,
  readActiveManifest,
  sha256,
  unitKey,
} from './cache.js';
import { emitParticipant } from './emitter.js';
import type { UnitSource } from './types.js';

const SOURCE_A = 'export function a(x: number): void {}';
const SOURCE_B = 'export function b(y: string): void {}';
const SOURCE_A_CHANGED = 'export function a(x: number, z: string): void {}';

function unit(path: string, text: string): UnitSource {
  return { path, text, formatFamily: 'typescript' };
}

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), 'brud-wrap-cache-'));

  t.after(() => rmSync(root, { recursive: true, force: true }));

  return root;
}

/** The real compiler steps, with a record of how often each ran. */
function countingDeps(): {
  scans: string[];
  emits: string[];
  scan: typeof scanUnit;
  emit: typeof emitParticipant;
} {
  const scans: string[] = [];
  const emits: string[] = [];

  return {
    scans,
    emits,
    scan: (source) => {
      scans.push(source.path);
      return scanUnit(source);
    },
    emit: (nir, options) => {
      emits.push(nir.path);
      return emitParticipant(nir, options);
    },
  };
}

/** The key of the cached entry for one known source text at a path. */
function keyFor(path: string, text: string): string {
  return unitKey(path, sha256(text), compilerFingerprint());
}

test('identical content at different paths produces distinct unit keys', () => {
  const contentDigest = sha256(SOURCE_A);
  const fingerprint = compilerFingerprint();

  assert.notEqual(unitKey('src/a.ts', contentDigest, fingerprint), unitKey('lib/a.ts', contentDigest, fingerprint));
  assert.equal(unitKey('src/a.ts', contentDigest, fingerprint), unitKey('src/a.ts', contentDigest, fingerprint));
});

test('the fingerprint changes when emission options change', () => {
  assert.notEqual(compilerFingerprint(), compilerFingerprint({ outputDirectory: 'gen' }));
  assert.notEqual(compilerFingerprint(), compilerFingerprint({ setupHooks: ['open'] }));
  assert.equal(compilerFingerprint(), compilerFingerprint());
});

test('a cache hit reuses the artifact without rescanning the unit', () => {
  const cache = createUnitCache();
  const deps = countingDeps();

  const first = compileUnits({ units: [unit('src/a.ts', SOURCE_A)], cache, deps });
  const second = compileUnits({ units: [unit('src/a.ts', SOURCE_A)], cache, deps });

  assert.equal(first.stats.compiled, 1);
  assert.deepEqual(second.stats, { hits: 1, compiled: 0, omitted: 0 });
  assert.equal(second.units[0]?.cached, true);
  assert.equal(second.units[0]?.content, first.units[0]?.content);
  assert.deepEqual(deps.scans, ['src/a.ts'], 'the unit is scanned once across both runs');
});

test('a content change recompiles only the modified unit', () => {
  const cache = createUnitCache();
  const deps = countingDeps();

  compileUnits({ units: [unit('src/a.ts', SOURCE_A), unit('src/b.ts', SOURCE_B)], cache, deps });

  const changed = compileUnits({
    units: [unit('src/a.ts', SOURCE_A_CHANGED), unit('src/b.ts', SOURCE_B)],
    cache,
    deps,
  });

  assert.deepEqual(changed.stats, { hits: 1, compiled: 1, omitted: 0 });
  assert.deepEqual(deps.scans.slice(2), ['src/a.ts'], 'only the modified unit is rescanned');
});

test('corrupted cached bytes fail digest verification and trigger recompilation', () => {
  const cache = createUnitCache();
  const deps = countingDeps();

  compileUnits({ units: [unit('src/a.ts', SOURCE_A)], cache, deps });

  const entry = cache.get(keyFor('src/a.ts', SOURCE_A));
  assert.ok(entry !== undefined);

  // Poison the stored bytes while leaving the recorded digest intact.
  cache.set({ ...entry, content: `${entry.content}\n// tampered` });

  const rerun = compileUnits({ units: [unit('src/a.ts', SOURCE_A)], cache, deps });

  assert.equal(rerun.stats.hits, 0);
  assert.equal(rerun.stats.compiled, 1);
  assert.equal(rerun.units[0]?.cached, false);
  assert.deepEqual(deps.scans, ['src/a.ts', 'src/a.ts'], 'the poisoned unit is scanned again');
});

test('a forced run ignores the cache and recompiles every unit', () => {
  const cache = createUnitCache();
  const deps = countingDeps();
  const units = [unit('src/a.ts', SOURCE_A), unit('src/b.ts', SOURCE_B)];

  compileUnits({ units, cache, deps });

  const forced = compileUnits({ units, cache, deps, force: true });

  assert.deepEqual(forced.stats, { hits: 0, compiled: 2, omitted: 0 });
  assert.equal(deps.scans.length, 4, 'each unit is scanned once per run');
  assert.equal(cache.size, 2, 'forced entries still repopulate the cache');
});

test('publication writes the generation and names it from the active pointer', (t) => {
  const root = tempRoot(t);
  const cache = createUnitCache(join(root, 'cache'));

  const published = compileAndPublish({ root, units: [unit('src/a.ts', SOURCE_A)], cache });

  assert.equal(readActiveGeneration(root), published.generationId);
  assert.ok(existsSync(join(published.directory, '.participants', 'src', 'a.participant.js')));
  assert.deepEqual(readActiveManifest(root)?.services.map((entry) => entry.path), ['.participants/src/a.participant.js']);
});

test('a second identical publication reuses the cache and produces the same generation', (t) => {
  const root = tempRoot(t);
  const cache = createUnitCache(join(root, 'cache'));
  const units = [unit('src/a.ts', SOURCE_A)];

  const first = compileAndPublish({ root, units, cache });
  const second = compileAndPublish({ root, units, cache });

  assert.equal(first.generationId, second.generationId);
  assert.equal(second.stats.compiled, 0);
  assert.equal(second.stats.hits, 1);
});

test('a deleted source unit is pruned from the active generation and its manifest', (t) => {
  const root = tempRoot(t);
  const cache = createUnitCache(join(root, 'cache'));

  compileAndPublish({ root, units: [unit('src/a.ts', SOURCE_A), unit('src/b.ts', SOURCE_B)], cache });

  const afterDelete = compileAndPublish({ root, units: [unit('src/a.ts', SOURCE_A)], cache });

  assert.deepEqual(afterDelete.pruned, ['.participants/src/b.participant.js']);
  assert.deepEqual(afterDelete.manifest.services.map((entry) => entry.path), ['.participants/src/a.participant.js']);
  assert.deepEqual(readActiveManifest(root)?.services.map((entry) => entry.path), ['.participants/src/a.participant.js']);
  assert.ok(!existsSync(join(afterDelete.directory, '.participants', 'src', 'b.participant.js')));
});

test('a failure during staging leaves the previous active generation intact', (t) => {
  const root = tempRoot(t);
  const cache = createUnitCache(join(root, 'cache'));

  const first = compileAndPublish({ root, units: [unit('src/a.ts', SOURCE_A)], cache });
  const activeFile = join(first.directory, '.participants', 'src', 'a.participant.js');
  const before = readFileSync(activeFile, 'utf8');

  const deps = countingDeps();
  deps.emit = () => {
    throw new Error('emission exploded');
  };

  assert.throws(
    () => compileAndPublish({ root, units: [unit('src/b.ts', SOURCE_B)], cache, deps }),
    /emission exploded/u,
  );

  assert.equal(readActiveGeneration(root), first.generationId, 'the active pointer is unchanged');
  assert.equal(readFileSync(activeFile, 'utf8'), before, 'the previous generation bytes are unchanged');

  const staging = join(root, 'staging');
  assert.ok(!existsSync(staging) || readdirSync(staging).length === 0, 'no staging is left behind');
});

test('a parse failure is omitted and never published', (t) => {
  const root = tempRoot(t);
  const cache = createUnitCache(join(root, 'cache'));

  const published = compileAndPublish({
    root,
    units: [unit('src/a.ts', SOURCE_A), unit('src/broken.ts', 'export function broken(a: string {')],
    cache,
  });

  assert.equal(published.stats.omitted, 1);
  assert.deepEqual(published.manifest.services.map((entry) => entry.path), ['.participants/src/a.participant.js']);
});

test('an on-disk cache survives a fresh store instance', (t) => {
  const root = tempRoot(t);
  const directory = join(root, 'cache');
  const deps = countingDeps();

  compileUnits({ units: [unit('src/a.ts', SOURCE_A)], cache: createUnitCache(directory), deps });

  const rerun = compileUnits({ units: [unit('src/a.ts', SOURCE_A)], cache: createUnitCache(directory), deps });

  assert.equal(rerun.stats.hits, 1);
  assert.deepEqual(deps.scans, ['src/a.ts'], 'the reloaded entry is trusted after digest verification');
});

test('a corrupt cache file is treated as a miss', (t) => {
  const root = tempRoot(t);
  const directory = join(root, 'cache');
  const deps = countingDeps();

  compileUnits({ units: [unit('src/a.ts', SOURCE_A)], cache: createUnitCache(directory), deps });
  writeFileSync(join(directory, `${keyFor('src/a.ts', SOURCE_A)}.json`), '{ not json', 'utf8');

  const rerun = compileUnits({ units: [unit('src/a.ts', SOURCE_A)], cache: createUnitCache(directory), deps });

  assert.equal(rerun.stats.hits, 0);
  assert.equal(rerun.stats.compiled, 1);
});
