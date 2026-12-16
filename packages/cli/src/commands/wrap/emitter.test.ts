import assert from 'node:assert/strict';
import { test } from 'node:test';
import ts from 'typescript';
import { scanUnit } from './astScanner.js';
import { composeManifest, emitParticipant, emitParticipants, participantId, relativeImport } from './emitter.js';
import { applyProfiles } from './profileClassifier.js';
import type { NormalizedInterfaceRepresentation, ProfileConfig } from './types.js';

function classified(path: string, text: string, config: ProfileConfig = {}): NormalizedInterfaceRepresentation {
  return applyProfiles(scanUnit({ path, text, formatFamily: 'typescript' }), config);
}

function parseErrors(content: string): string[] {
  const source = ts.createSourceFile('generated.js', content, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const diagnostics = (source as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? [];

  return diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
}

test('relative imports resolve back to the host unit across nesting levels', () => {
  assert.equal(relativeImport('.participants/user.participant.ts', 'user.ts'), '../user.ts');
  assert.equal(relativeImport('.participants/src/user.participant.ts', 'src/user.ts'), '../../src/user.ts');
  assert.equal(
    relativeImport('.participants/src/api/order.participant.ts', 'src/api/order.ts'),
    '../../../src/api/order.ts',
  );
  assert.equal(
    relativeImport('.participants/a/b/c/deep.participant.ts', 'a/b/c/deep.ts'),
    '../../../../a/b/c/deep.ts',
  );
});

test('emitted imports are relative and never absolute', () => {
  const artifact = emitParticipant(classified('src/api/order.ts', 'export function list(): void {}'));
  const match = /import \* as host from '([^']+)';/u.exec(artifact.content);

  assert.ok(match !== null);
  const specifier = match[1];

  assert.ok(specifier.startsWith('.'));
  assert.ok(!specifier.startsWith('/'));
  assert.ok(specifier.endsWith('.ts'), 'the host import points at the real source file');
  assert.ok(!artifact.path.startsWith('/'));
});

test('native extension fidelity is preserved across ts, js, mjs and cjs', () => {
  const cases = [
    ['src/a.ts', '.participant.js'],
    ['src/a.js', '.participant.js'],
    ['src/a.mjs', '.participant.mjs'],
    ['src/a.cjs', '.participant.cjs'],
  ] as const;

  for (const [source, suffix] of cases) {
    const artifact = emitParticipant(classified(source, 'export function run(a: number): void {}'));

    assert.ok(artifact.path.endsWith(suffix), `expected ${artifact.path} to end with ${suffix}`);
  }
});

test('a direct operation emits a direct invocation returning a success result', () => {
  const artifact = emitParticipant(classified('src/math.ts', 'export function add(a: number, b: number): number { return a + b; }'));

  assert.match(artifact.content, /case 'add': \{/u);
  assert.match(artifact.content, /invokeDirect\('add', \[parameters\['a'\], parameters\['b'\]\]\)/u);
  assert.match(artifact.content, /return \{ status: 'success', data \};/u);
  assert.ok(!artifact.content.includes('callController'));
  assert.ok(!artifact.content.includes('ensureInit'));
});

test('a web operation emits the callController shim with status, json and send', () => {
  const artifact = emitParticipant(classified('src/api/users.ts', 'export function createUser(req: Request, res: Response): void {}'));

  assert.match(artifact.content, /async function callController\(/u);
  assert.match(artifact.content, /case 'createUser': \{\n\s+return await callController\('createUser', parameters\);/u);
  assert.match(artifact.content, /status\(code\)/u);
  assert.match(artifact.content, /json\(body\)/u);
  assert.match(artifact.content, /send\(body\)/u);
});

test('a lifecycle operation emits the initialization guard', () => {
  const artifact = emitParticipant(
    classified('src/store.ts', 'export function open(limit: number): void {}\nexport function read(id: string): string { return id; }', {
      operations: { read: { profile: 'L' } },
      setupHooks: ['open'],
    }),
    { setupHooks: ['open'] },
  );

  assert.match(artifact.content, /let initialized = false;/u);
  assert.match(artifact.content, /async function ensureInit\(\)/u);
  assert.match(artifact.content, /const start = hostTarget\('open'\);/u);
  assert.match(artifact.content, /await ensureInit\(\);/u);
});

test('a lifecycle unit without a setup hook still emits a guard', () => {
  const artifact = emitParticipant(
    classified('src/cache.ts', 'export function read(id: string): string { return id; }', {
      operations: { read: { profile: 'L' } },
    }),
  );

  assert.match(artifact.content, /async function ensureInit\(\)/u);
  assert.ok(!artifact.content.includes("const start = hostTarget('"), 'no setup hook is called');
});

test('the emitted participant declares an id, exposure, kind and operation schemas', () => {
  const artifact = emitParticipant(
    classified('src/api/orders.ts', 'export function list(limit: number, filter?: string): void {}'),
  );

  assert.match(artifact.content, /export async function createService\(context\)/u);
  assert.match(artifact.content, /await import\('@brud\/sdk\/participant'\)/u);
  assert.match(artifact.content, /return defineParticipant\(\{/u);
  assert.match(artifact.content, /id: 'wrap\.src\.api\.orders'/u);
  assert.match(artifact.content, /'brud\.wrap\.src\.api\.orders': \{/u);
  assert.match(artifact.content, /policy: \{ policyVersion: 2 \}/u);
  assert.match(artifact.content, /kind: 'orders'/u);
  assert.match(artifact.content, /'list': \{ description: 'Invokes list', input: \{ "type": "object", "properties": \{ "limit": \{ "type": "number" \}, "filter": \{ "type": "string" \} \}, "required": \["limit"\] \} \}/u);
});

test('the generated source parses without syntax errors for every profile', () => {
  const artifact = emitParticipant(
    classified(
      'src/mixed.ts',
      [
        'export function add(a: number, b: number): number { return a + b; }',
        'export function createUser(req: Request, res: Response): void {}',
        'export function read(id: string): string { return id; }',
      ].join('\n'),
      { operations: { read: { profile: 'L' } }, setupHooks: ['add'] },
    ),
    { setupHooks: ['add'] },
  );

  assert.deepEqual(parseErrors(artifact.content), []);
});

test('emitted ESM keeps the dynamic defineParticipant import and service export intact', () => {
  const artifact = emitParticipant(classified('src/api/order.ts', 'export function list(): void {}'));

  assert.match(artifact.content, /export async function createService\(context\)/u);
  assert.match(artifact.content, /await import\('@brud\/sdk\/participant'\)/u);
  assert.ok(!artifact.content.includes('interface '), 'no type declarations survive');
});

test('a .cjs source emits CommonJS that Node can load', () => {
  const artifact = emitParticipant(classified('src/legacy.cjs', 'module.exports = { run() { return 1; } };'));

  assert.match(artifact.content, /require\(['"]@brud\/sdk\/participant['"]\)/u);
  assert.match(artifact.content, /exports\.createService =/u);
  assert.ok(!/^\s*(import|export)\s/mu.test(artifact.content), 'no ESM syntax in a .cjs artifact');
});

test('participant ids are stable and derived from the unit path', () => {
  assert.equal(participantId('order.ts'), 'wrap.order');
  assert.equal(participantId('src/api/order.ts'), 'wrap.src.api.order');
  assert.equal(participantId('src/OrderService.ts'), 'wrap.src.order-service');
  assert.equal(participantId('src/api/order.ts'), participantId('src/api/order.ts'));
});

test('composition manifest lists every emitted participant in sorted order', () => {
  const units = [
    classified('src/b.ts', 'export function b(): void {}'),
    classified('src/a.ts', 'export function a(): void {}'),
    classified('lib/c.mjs', 'export function c(): void {}'),
  ];
  const artifacts = emitParticipants(units);
  const manifest = composeManifest(artifacts);

  assert.deepEqual(manifest.services.map((entry) => entry.path), [
    '.participants/lib/c.participant.mjs',
    '.participants/src/a.participant.js',
    '.participants/src/b.participant.js',
  ]);
  assert.equal(manifest.services.every((entry) => typeof entry.path === 'string'), true);
});

test('an output directory changes artifact paths without breaking the relative import', () => {
  const unit = classified('src/api/order.ts', 'export function list(): void {}');
  const defaultArtifact = emitParticipant(unit);
  const customArtifact = emitParticipant(unit, { outputDirectory: 'generated' });

  assert.equal(defaultArtifact.path, '.participants/src/api/order.participant.js');
  assert.equal(customArtifact.path, 'generated/src/api/order.participant.js');

  const specifier = /import \* as host from '([^']+)';/u.exec(customArtifact.content)?.[1];

  assert.equal(specifier, '../../../src/api/order.ts');
});

test('emission is deterministic for unchanged input', () => {
  const unit = classified('src/api/order.ts', 'export function list(limit: number): void {}');

  assert.deepEqual(emitParticipant(unit), emitParticipant(unit));
});

test('no generated source contains an absolute filesystem path', () => {
  const artifact = emitParticipant(classified('src/api/order.ts', 'export function list(): void {}'));

  assert.ok(!/["']\/(?:home|media|Users|tmp)\//u.test(artifact.content));
  assert.ok(!/\b[A-Za-z]:\\/u.test(artifact.content));
});
