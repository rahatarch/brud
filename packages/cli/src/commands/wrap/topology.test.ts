import assert from 'node:assert/strict';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { findCollisions, mirrorPath, planTopology, resolveArtifactPath } from './topology.js';
import { WrapCompileError } from './types.js';

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error: unknown) {
    if (error instanceof WrapCompileError) {
      return error.code;
    }

    throw error;
  }

  return undefined;
}

test('mirrorPath preserves nested directories and mirrors the stem', () => {
  assert.deepEqual(mirrorPath('src/models/user.ts'), {
    sourcePath: 'src/models/user.ts',
    artifactPath: 'src/models/user.participant.ts',
    formatFamily: 'typescript',
  });

  assert.equal(mirrorPath('a/b/c/deep/file.ts').artifactPath, 'a/b/c/deep/file.participant.ts');
  assert.equal(mirrorPath('root.ts').artifactPath, 'root.participant.ts');
  assert.equal(mirrorPath('./src//order.ts').artifactPath, 'src/order.participant.ts');
});

test('mirrorPath preserves native format fidelity across ts, js, mjs and cjs', () => {
  const cases = [
    ['src/a.ts', 'src/a.participant.ts', 'typescript'],
    ['src/a.js', 'src/a.participant.js', 'javascript'],
    ['src/a.mjs', 'src/a.participant.mjs', 'esm'],
    ['src/a.cjs', 'src/a.participant.cjs', 'commonjs'],
  ] as const;

  for (const [source, artifact, family] of cases) {
    const mirrored = mirrorPath(source);

    assert.equal(mirrored.artifactPath, artifact);
    assert.equal(mirrored.formatFamily, family);
  }
});

test('mirrorPath refuses an unknown extension with WRAP_UNSUPPORTED_FORMAT', () => {
  assert.equal(codeOf(() => mirrorPath('src/style.css')), 'WRAP_UNSUPPORTED_FORMAT');
  assert.equal(codeOf(() => mirrorPath('src/extensionless')), 'WRAP_UNSUPPORTED_FORMAT');
});

test('planTopology refuses a stem collision and names every path in the group', () => {
  let caught: WrapCompileError | undefined;

  try {
    planTopology(['src/foo.ts', 'src/foo.js']);
  } catch (error: unknown) {
    caught = error instanceof WrapCompileError ? error : undefined;
  }

  assert.ok(caught instanceof WrapCompileError);
  assert.equal(caught.code, 'WRAP_COLLISION_STEM');
  assert.deepEqual([...caught.paths].sort(), ['src/foo.js', 'src/foo.ts']);
});

test('planTopology refuses a case-folding collision on a case-insensitive volume', () => {
  const paths = ['src/user.ts', 'src/User.ts'];

  assert.equal(codeOf(() => planTopology(paths, { caseInsensitive: true })), 'WRAP_COLLISION_CASE');

  const diagnostic = findCollisions(paths, { caseInsensitive: true }).find((entry) => entry.code === 'WRAP_COLLISION_CASE');

  assert.ok(diagnostic !== undefined);
  assert.deepEqual([...diagnostic.paths].sort(), ['src/User.ts', 'src/user.ts']);
});

test('a case-insensitive plan still accepts paths that do not fold together', () => {
  const plan = planTopology(['src/user.ts', 'src/account.ts'], { caseInsensitive: true });

  assert.deepEqual(plan.units.map((unit) => unit.sourcePath), ['src/account.ts', 'src/user.ts']);
});

test('a case-sensitive plan keeps paths that differ only in case as distinct units', () => {
  const plan = planTopology(['src/user.ts', 'src/User.ts']);

  assert.equal(plan.units.length, 2);
});

test('planTopology emits a canonical, sorted unit list with no collisions', () => {
  const plan = planTopology(['src/z/order.ts', 'src/a/user.mjs', 'lib/index.cjs']);

  assert.deepEqual(plan.units.map((unit) => unit.sourcePath), ['lib/index.cjs', 'src/a/user.mjs', 'src/z/order.ts']);
  assert.equal(findCollisions(['src/z/order.ts', 'src/a/user.mjs']).length, 0);
});

test('mirrorPath refuses path traversal and absolute paths', () => {
  assert.equal(codeOf(() => mirrorPath('../escape.ts')), 'WRAP_PATH_ESCAPE');
  assert.equal(codeOf(() => mirrorPath('src/../../escape.ts')), 'WRAP_PATH_ESCAPE');
  assert.equal(codeOf(() => mirrorPath('/etc/passwd.ts')), 'WRAP_PATH_ESCAPE');
  assert.equal(codeOf(() => mirrorPath('C:/windows/x.ts')), 'WRAP_PATH_ESCAPE');
  assert.equal(codeOf(() => mirrorPath('src/\0x.ts')), 'WRAP_PATH_ESCAPE');
});

test('resolveArtifactPath confines artifacts to the output root', () => {
  const root = resolve('/tmp/wrap-out');
  const inside = resolveArtifactPath(root, 'src/models/user.participant.ts');

  assert.equal(inside, join(root, 'src', 'models', 'user.participant.ts'));
  assert.ok(inside.startsWith(root + sep));
  assert.equal(codeOf(() => resolveArtifactPath(root, '../escape.participant.ts')), 'WRAP_PATH_ESCAPE');
  assert.equal(codeOf(() => resolveArtifactPath(root, 'src/../../escape.participant.ts')), 'WRAP_PATH_ESCAPE');
  assert.equal(codeOf(() => resolveArtifactPath(root, '/abs/escape.participant.ts')), 'WRAP_PATH_ESCAPE');
});
