import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkPages, loadMap, mirror, requiredPages } from '../lib/sync.mjs';

function makeTempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'brud-docs-sync-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeAllPages(dir, overrides = {}) {
  mkdirSync(dir, { recursive: true });
  for (const page of requiredPages) {
    const content = Object.hasOwn(overrides, page) ? overrides[page] : `# ${page}\n\nContent.\n`;
    if (content !== null) {
      writeFileSync(join(dir, page), content, 'utf8');
    }
  }
}

test('1. a package with all eight pages passes checkPages', (t) => {
  const dir = makeTempDir(t);
  writeAllPages(dir);
  assert.deepEqual(checkPages(dir), []);
});

test('2. a package missing one page fails and names that page', (t) => {
  const dir = makeTempDir(t);
  writeAllPages(dir, { 'for-agents.md': null });
  assert.deepEqual(checkPages(dir), ['for-agents.md']);
});

test('3. a page with Not applicable: <reason> passes', (t) => {
  const dir = makeTempDir(t);
  writeAllPages(dir, {
    'config-and-security.md': '\nNot applicable: package has no configuration or secrets.\n',
  });
  assert.deepEqual(checkPages(dir), []);
});

test('4. a page with Not applicable: and no reason fails', (t) => {
  const dir = makeTempDir(t);
  writeAllPages(dir, {
    'troubleshooting.md': 'Not applicable:   \n',
  });
  const missing = checkPages(dir);
  assert.equal(missing.length, 1);
  assert.match(missing[0], /^troubleshooting\.md/);
});

test('5. mirror removes an extra file in the target and copies a changed file', (t) => {
  const root = makeTempDir(t);
  const src = join(root, 'src');
  const dst = join(root, 'dst');
  writeAllPages(src, { 'usage.md': 'updated usage\n' });
  mkdirSync(dst, { recursive: true });
  writeFileSync(join(dst, 'usage.md'), 'old usage\n', 'utf8');
  writeFileSync(join(dst, 'stale.md'), 'remove me\n', 'utf8');

  mirror(src, dst);

  assert.equal(readFileSync(join(dst, 'usage.md'), 'utf8'), 'updated usage\n');
  assert.equal(existsSync(join(dst, 'stale.md')), false);
});

test('6. mirror does not touch a file outside the target folder', (t) => {
  const root = makeTempDir(t);
  const src = join(root, 'src');
  const dst = join(root, 'nested', 'dst');
  const outsideFile = join(root, 'outside.md');
  writeAllPages(src);
  writeFileSync(outsideFile, 'keep me\n', 'utf8');

  mirror(src, dst);

  assert.equal(readFileSync(outsideFile, 'utf8'), 'keep me\n');
});

test('7. loadMap rejects a target path outside docs-next/', (t) => {
  const root = makeTempDir(t);
  const mapFile = join(root, 'packages.json');
  writeFileSync(
    mapFile,
    JSON.stringify({
      adopted: ['pkg'],
      packages: { pkg: { source: 'packages/pkg/docs', target: 'docs/pkg' } },
    }),
  );
  assert.throws(() => loadMap(mapFile), /inside docs-next\//);
});

test('8. loadMap rejects an adopted package that has no packages entry', (t) => {
  const root = makeTempDir(t);
  const mapFile = join(root, 'packages.json');
  writeFileSync(
    mapFile,
    JSON.stringify({
      adopted: ['missing-pkg'],
      packages: {},
    }),
  );
  assert.throws(() => loadMap(mapFile), /has no entry in packages/);
});
