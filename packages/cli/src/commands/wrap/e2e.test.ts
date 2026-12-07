import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main } from '../../main.js';
import type { Io } from '../../core/io.js';

const REPO = fileURLToPath(new URL('../../../../../', import.meta.url));

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** Runs `brud <argv>` in `cwd` without touching the process. */
async function run(cwd: string, argv: readonly string[]): Promise<Run> {
  let out = '';
  let err = '';
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    cwd,
    env: { ...process.env },
    stdin: process.stdin,
    isTty: false,
  };

  const code = await main(argv, io);

  return { code, out, err };
}

/**
 * A temp project whose `@brud/*` links point at this workspace, so the generated
 * participants and the kernel resolve the same packages the CLI does.
 */
function makeProject(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'brud-wrap-e2e-'));
  const scope = join(dir, 'node_modules', '@brud');

  mkdirSync(scope, { recursive: true });

  for (const name of ['kernel', 'sdk', 'daemon']) {
    symlinkSync(join(REPO, 'packages', name), join(scope, name), 'junction');
  }

  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'wrap-fixture', type: 'module' }), 'utf8');
  mkdirSync(join(dir, 'src'), { recursive: true });

  writeFileSync(join(dir, 'src', 'service.ts'), [
    'export function listUsers(limit: number): { id: number }[] { return [{ id: 1 }]; }',
    'export function addUser(name: string): { id: number; name: string } { return { id: 1, name }; }',
    'export function removeUser(id: string): void {}',
  ].join('\n'), 'utf8');

  writeFileSync(join(dir, 'src', 'users.ts'), [
    'export function createUser(req: { body: unknown }, res: { status(code: number): unknown; json(body: unknown): void }): void {',
    '  res.status(200).json({ created: true });',
    '}',
  ].join('\n'), 'utf8');

  t.after(() => rmSync(dir, { recursive: true, force: true }));

  return dir;
}

test('wrap discovers, compiles and publishes native-extension participants with resolvable imports', async (t) => {
  const dir = makeProject(t);
  const result = await run(dir, ['wrap', '.']);

  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /Wrapped 2 unit\(s\)/u);
  assert.match(result.out, /profiles: 3 direct, 1 web, 0 lifecycle/u);

  const service = join(dir, 'brudos', 'src', 'service.participant.ts');
  const users = join(dir, 'brudos', 'src', 'users.participant.ts');

  assert.ok(existsSync(service), 'the service participant keeps the .ts extension');
  assert.ok(existsSync(users));

  const usersSource = readFileSync(users, 'utf8');
  assert.match(usersSource, /import \* as host from '\.\.\/\.\.\/src\/users\.js';/u);
  assert.match(usersSource, /async function callController\(/u, 'a web controller gets the shim');
  assert.ok(!readFileSync(service, 'utf8').includes('callController'), 'a pure function needs no shim');
});

test('wrap writes a composition and an mcp config with safe risk levels', async (t) => {
  const dir = makeProject(t);
  const result = await run(dir, ['wrap', '.', '--mcp']);

  assert.equal(result.code, 0, result.err);

  const config = JSON.parse(readFileSync(join(dir, 'brud.config.json'), 'utf8')) as { services: { path: string; official?: boolean }[] };
  const generated = config.services.filter((entry) => entry.path.startsWith('./brudos/'));

  assert.deepEqual(generated.map((entry) => entry.path), [
    './brudos/src/service.participant.ts',
    './brudos/src/users.participant.ts',
  ]);
  assert.equal(config.services.some((entry) => entry.path.startsWith('kernel:')), true, 'hardcore services are listed');

  const mcp = JSON.parse(readFileSync(join(dir, 'brud.mcp.json'), 'utf8')) as { risk: Record<string, string>; defaultRisk: string };

  assert.equal(mcp.risk['service.listUsers'], 'allow', 'a read operation is allowed');
  assert.equal(mcp.risk['service.addUser'], 'ask', 'a mutation asks first');
  assert.equal(mcp.risk['service.removeUser'], 'block', 'a removal is blocked');
  assert.equal(mcp.risk['users.createUser'], 'ask', 'a web controller asks first');
  assert.equal(mcp.defaultRisk, 'ask');
});

test('a second run reports all cache hits and stays fast', async (t) => {
  const dir = makeProject(t);

  assert.equal((await run(dir, ['wrap', '.'])).code, 0);

  const second = await run(dir, ['wrap', '.', '--json']);
  const summary = JSON.parse(second.out) as { hits: number; compiled: number; durationMs: number };

  assert.equal(second.code, 0, second.err);
  assert.equal(summary.compiled, 0, 'nothing is recompiled');
  assert.equal(summary.hits, 2, 'both units are cache hits');
  assert.ok(summary.durationMs < 50, `a warm run takes ${String(summary.durationMs)} ms, under 50`);
});

test('--force recompiles every unit and --dry-run writes nothing', async (t) => {
  const dir = makeProject(t);

  await run(dir, ['wrap', '.']);
  const forced = await run(dir, ['wrap', '.', '--force', '--json']);
  const forcedSummary = JSON.parse(forced.out) as { hits: number; compiled: number };

  assert.equal(forcedSummary.hits, 0);
  assert.equal(forcedSummary.compiled, 2);

  const fresh = makeProject(t);
  const dry = await run(fresh, ['wrap', '.', '--dry-run', '--json']);
  const drySummary = JSON.parse(dry.out) as { dryRun: boolean; scanned: number };

  assert.equal(dry.code, 0, dry.err);
  assert.equal(drySummary.dryRun, true);
  assert.equal(drySummary.scanned, 2);
  assert.ok(!existsSync(join(fresh, 'brudos')), 'no output is written');
  assert.ok(!existsSync(join(fresh, 'brud.config.json')), 'no composition is written');
});

test('a deleted unit is pruned from the next composition', async (t) => {
  const dir = makeProject(t);

  await run(dir, ['wrap', '.']);
  rmSync(join(dir, 'src', 'users.ts'));

  const result = await run(dir, ['wrap', '.', '--json']);
  const summary = JSON.parse(result.out) as { pruned: number };

  assert.equal(summary.pruned, 1);
  assert.ok(!existsSync(join(dir, 'brudos', 'src', 'users.participant.ts')), 'the orphaned artifact is gone');

  const config = JSON.parse(readFileSync(join(dir, 'brud.config.json'), 'utf8')) as { services: { path: string }[] };
  assert.ok(!config.services.some((entry) => entry.path.includes('users')), 'the manifest no longer lists it');
});

test('the generated composition boots and routes an operation through the kernel', async (t) => {
  const dir = makeProject(t);

  await run(dir, ['wrap', '.']);

  const kernelPath = resolve(REPO, 'packages', 'kernel', 'dist', 'index.js');

  if (!existsSync(kernelPath)) {
    t.skip('the kernel is not built; run npm run build:kernel to exercise the boot test');
    return;
  }

  // A file URL, not a raw path: a Windows absolute path is not a valid ESM specifier.
  const kernel = await import(pathToFileURL(kernelPath).href) as {
    bootKernel: (config: string, options: unknown) => Promise<KernelRuntime>;
    provisionIdentityRegistryStorage: (path: string) => void;
    ExposedApiRegistryToken: unknown;
  };

  const identity = join(dir, '.brud', 'identity.json');
  mkdirSync(join(dir, '.brud'), { recursive: true });
  kernel.provisionIdentityRegistryStorage(identity);

  const booted = await kernel.bootKernel(join(dir, 'brud.config.json'), {
    options: { 'identity.registry.path': identity, 'router.root': join(dir, '.brud') },
  });

  t.after(async () => {
    if (booted.lifecycleState === 'RUNNING') {
      await booted.shutdown();
    }
  });

  const outcome = await booted.runHostCall({ capabilities: [] }, async () => {
    const registry = booted.requestAccess({ callerId: 'brud.wrap.e2e', tier: 'core', options: {} }, kernel.ExposedApiRegistryToken) as RegistrySlice;
    const syntax = registry.resolve<SyntaxSlice>('syntax.route');

    return {
      kinds: [...syntax.kinds()].map((entry) => entry.kind),
      list: await syntax.route('[BRUD]\n[CALL service listUsers]\nlimit: 3\n[END]\n[/BRUD]'),
      web: await syntax.route('[BRUD]\n[CALL users createUser]\n[END]\n[/BRUD]'),
    };
  });

  assert.ok(outcome.kinds.includes('service'), `kinds registered: ${outcome.kinds.join(', ')}`);
  assert.ok(outcome.kinds.includes('users'));
  assert.equal(outcome.list.status, 'success');
  assert.equal(outcome.web.status, 'success');
  assert.equal(outcome.web.operations[0]?.result?.status, 'success');
});

interface KernelRuntime {
  readonly lifecycleState: string;
  shutdown(): Promise<void>;
  runHostCall<T>(session: { capabilities: string[] }, use: () => Promise<T>): Promise<T>;
  requestAccess(session: { callerId: string; tier: string; options: Record<string, unknown> }, token: unknown): unknown;
}

interface RegistrySlice {
  resolve<T>(name: string): T;
}

interface SyntaxSlice {
  kinds(): readonly { kind: string }[];
  route(text: string): Promise<{ status: string; operations: readonly { result?: { status?: string } }[] }>;
}
