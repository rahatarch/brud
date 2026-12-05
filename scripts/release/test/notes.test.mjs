import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assembleNotes, extractChangesSection } from '../lib/assemble-notes.mjs';
import { buildBody, checkNotes } from '../lib/notes.mjs';

const good = `# BrudOS 0.0.2

## Summary
A patch release that fixes two bugs in the daemon.

## Changes
### Fixed
- **daemon:** Closed idle sockets. (#12)
`;

test('good notes pass', () => assert.deepEqual(checkNotes(good, '0.0.2'), []));

test('the title must carry the version', () => {
  assert.ok(checkNotes(good.replace('0.0.2', '0.0.3'), '0.0.2').some((p) => /first line/.test(p)));
});

test('Summary and Changes are required, except Changes on a first release', () => {
  const noChanges = '# BrudOS 0.0.1\n\n## Summary\nThe first public release of the core.\n';
  assert.ok(checkNotes(noChanges, '0.0.1').some((p) => /Changes/.test(p)));
  assert.deepEqual(checkNotes(noChanges, '0.0.1', { first: true }), []);
  assert.ok(checkNotes('# BrudOS 0.0.1\n\n## Changes\n- x\n', '0.0.1').some((p) => /Summary/.test(p)));
  assert.ok(checkNotes('# BrudOS 0.0.1\n\n## Summary\nshort\n', '0.0.1', { first: true }).some((p) => /too short/.test(p)));
});

test('generated sections must not be written by hand', () => {
  const text = `${good}\n## Packages\n| a |\n## Verification\nx\n`;
  const problems = checkNotes(text, '0.0.2');
  assert.ok(problems.some((p) => /Packages/.test(p)));
  assert.ok(problems.some((p) => /Verification/.test(p)));
});

test('placeholders and leaks are caught', () => {
  assert.ok(checkNotes(`${good}\n- **<component>:** <what changed>\n`, '0.0.2').some((p) => /placeholder/.test(p)));
  assert.ok(checkNotes(`${good}\nTODO fix this\n`, '0.0.2').some((p) => /placeholder/.test(p)));
  assert.ok(checkNotes(`${good}\nSee .internal_docs/x.md\n`, '0.0.2').some((p) => /internal ledger/.test(p)));
  assert.ok(checkNotes(`${good}\nBuilt in /home/me/work\n`, '0.0.2').some((p) => /machine-specific/.test(p)));
  assert.ok(checkNotes(`${good}\nnpm_abcdefghijklmnopqrstuvwxyz0123\n`, '0.0.2').some((p) => /npm token/.test(p)));
  assert.ok(checkNotes(`${good}\nghp_abcdefghijklmnopqrstuvwxyz0123\n`, '0.0.2').some((p) => /GitHub token/.test(p)));
});

test('the body appends Packages and Verification and a compare link', () => {
  const body = buildBody({
    notes: good,
    packages: [{ name: '@brud/kernel', version: '0.0.2', integrity: `sha512-${'A'.repeat(40)}` }],
    crates: [{ name: 'brud-sdk', version: '0.0.2', integrity: `sha512-${'B'.repeat(40)}` }],
    nodeRange: '>=22',
    commit: 'abc123', tag: 'v0.0.2', runUrl: 'https://example.test/run/1',
    repo: 'o/r', previousTag: 'v0.0.1',
  });
  assert.match(body, /## Packages/);
  assert.match(body, /\| `@brud\/kernel` \| 0\.0\.2 \|/);
  assert.match(body, /\| \[`brud-sdk`\]\(https:\/\/crates\.io\/crates\/brud-sdk\/0\.0\.2\) \| 0\.0\.2 \| `sha512-B+\.\.\.` \|/);
  assert.match(body, /Requires Node\.js >=22\./);
  assert.match(body, /## Verification/);
  assert.match(body, /abc123/);
  assert.match(body, /compare\/v0\.0\.1\.\.\.v0\.0\.2/);
  assert.deepEqual(checkNotes(body.replace(/## Packages[\s\S]*/, ''), '0.0.2'), []);
});

test('with no previous tag the body links the commit history', () => {
  const body = buildBody({ notes: good, packages: [], commit: 'x', tag: 'v0.0.1', repo: 'o/r' });
  assert.match(body, /commits\/v0\.0\.1/);
});

test('crate rows link the name to crates.io and show the SRI sha512 hash', () => {
  const integrity = `sha512-${'C'.repeat(88)}`;
  const body = buildBody({
    notes: good,
    packages: [],
    crates: [{ name: 'brud-daemon-client', version: '0.0.2', integrity }],
    commit: 'abc123', tag: 'v0.0.2', repo: 'o/r',
  });
  assert.match(body, /\| \[`brud-daemon-client`\]\(https:\/\/crates\.io\/crates\/brud-daemon-client\/0\.0\.2\) \| 0\.0\.2 \| `sha512-C+\.\.\.` \|/);
  const crateRow = body.split('\n').find((line) => line.includes('brud-daemon-client'));
  assert.ok(crateRow);
  const integrityCell = crateRow.split('|')[3] ?? '';
  assert.doesNotMatch(integrityCell, /https:\/\/crates\.io/);
  assert.match(integrityCell, /`sha512-C+\.\.\.`/);
});

test('a crate without integrity fails instead of rendering a URL in the integrity column', () => {
  assert.throws(
    () => buildBody({
      notes: good,
      packages: [],
      crates: [{ name: 'brud-sdk', version: '0.0.2' }],
      commit: 'abc', tag: 'v0.0.2', repo: 'o/r',
    }),
    /missing SHA-512 integrity/,
  );
});

test('assembleNotes supports custom summary and falls back when empty or omitted', () => {
  const root = mkdtempSync(join(tmpdir(), 'brud-assemble-'));
  try {
    const dir = join(root, '.changes', 'unreleased');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '20261204-core-fix.md'), `---
group: core
component: kernel
type: Fixed
bump: patch
issue: 10
pr: 11
breaking: false
---

Closed idle sockets cleanly.
`, 'utf8');

    const custom = assembleNotes('core', '0.1.1', 'BrudOS', {
      root,
      summary: '  Custom summary testing physical replacement.  ',
    });
    assert.match(custom, /## Summary\nCustom summary testing physical replacement\.\n/);
    assert.deepEqual(checkNotes(custom, '0.1.1'), []);

    const blankFallback = assembleNotes('core', '0.1.1', 'BrudOS', { root, summary: '   ' });
    assert.match(blankFallback, /## Summary\nThis release ships 1 change for BrudOS 0\.1\.1\.\n/);

    const stringRootFallback = assembleNotes('core', '0.1.1', 'BrudOS', root);
    assert.match(stringRootFallback, /## Summary\nThis release ships 1 change for BrudOS 0\.1\.1\.\n/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('two-tier fragments route user-facing text to assembleNotes and technical text to extractChangesSection', () => {
  const root = mkdtempSync(join(tmpdir(), 'brud-twotier-'));
  try {
    const dir = join(root, '.changes', 'unreleased');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '20261205-kernel-twotier.md'), `---
group: core
component: kernel
type: Changed
bump: minor
issue: 94
pr: 95
breaking: true
---

Improved capability validation errors so Builders see actionable refusal reasons.

### Changelog

Refactored \`CapabilityGate.evaluate()\` to return structured \`RefusalReason\` codes instead of throwing \`Error\`.

### Migration

Update callers to inspect \`outcome.reason\` instead of catching exceptions.
`, 'utf8');

    const notes = assembleNotes('core', '0.2.0', 'BrudOS', { root });
    assert.match(notes, /Improved capability validation errors so Builders see actionable refusal reasons\./);
    assert.doesNotMatch(notes, /CapabilityGate\.evaluate/);
    assert.match(notes, /Update callers to inspect `outcome\.reason` instead of catching exceptions\./);

    const changelog = extractChangesSection('core', { root });
    assert.match(changelog, /### Changed/);
    assert.match(changelog, /Refactored `CapabilityGate\.evaluate\(\)` to return structured `RefusalReason` codes instead of throwing `Error`\./);
    assert.doesNotMatch(changelog, /Improved capability validation errors/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('extractChangesSection falls back to user-facing text when ### Changelog is omitted or empty', () => {
  const root = mkdtempSync(join(tmpdir(), 'brud-twotier-fallback-'));
  try {
    const dir = join(root, '.changes', 'unreleased');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '20261205-sdk-omitted.md'), `---
group: core
component: sdk
type: Added
bump: patch
issue: 94
pr: 96
breaking: false
---

Added helper for reading typed configuration values.
`, 'utf8');
    writeFileSync(join(dir, '20261205-daemon-empty.md'), `---
group: core
component: daemon
type: Fixed
bump: patch
issue: 94
pr: 97
breaking: false
---

Fixed socket cleanup on abrupt client disconnect.

### Changelog
`, 'utf8');

    const changelog = extractChangesSection('core', { root });
    assert.match(changelog, /- \*\*sdk:\*\* Added helper for reading typed configuration values\. \(#96\)/);
    assert.match(changelog, /- \*\*daemon:\*\* Fixed socket cleanup on abrupt client disconnect\. \(#97\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
