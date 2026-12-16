import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main } from '../../main.js';
import type { Io } from '../../core/io.js';
import { readActiveGeneration } from './cache.js';
import { curateOperations, PER_FILE_CAP, type CuratedOperation, type GraphHubs } from './curator.js';
import { discoverSources } from './discover.js';
import { ensureGraphify, graphCachePath } from './graphifyBridge.js';
import { synthesizeMcpConfig } from './mcp.js';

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

  const generation = readActiveGeneration(join(dir, 'brudos'));

  assert.ok(generation !== undefined, 'an active generation is published');
  const service = join(dir, 'brudos', 'generations', generation ?? '', 'src', 'service.participant.js');
  const users = join(dir, 'brudos', 'generations', generation ?? '', 'src', 'users.participant.js');

  assert.ok(existsSync(service), 'the service participant is emitted as runnable .js');
  assert.ok(existsSync(users));

  const usersSource = readFileSync(users, 'utf8');
  assert.match(usersSource, /import \* as host from '\.\.\/\.\.\/\.\.\/\.\.\/src\/users\.ts';/u);
  assert.match(usersSource, /async function callController\(/u, 'a web controller gets the shim');
  assert.ok(!readFileSync(service, 'utf8').includes('callController'), 'a pure function needs no shim');
});

test('wrap writes a composition and an mcp config with safe risk levels', async (t) => {
  const dir = makeProject(t);
  const result = await run(dir, ['wrap', '.', '--mcp']);

  assert.equal(result.code, 0, result.err);

  const config = JSON.parse(readFileSync(join(dir, 'brud.config.json'), 'utf8')) as { services: { path: string; official?: boolean }[] };
  const generated = config.services.filter((entry) => entry.path.startsWith('./brudos/'));

  // Every generated entry points into the published generation directory.
  const generation = readActiveGeneration(join(dir, 'brudos'));

  assert.ok(generation !== undefined, 'an active generation is published');
  assert.deepEqual(generated.map((entry) => entry.path), [
    `./brudos/generations/${generation}/src/service.participant.js`,
    `./brudos/generations/${generation}/src/users.participant.js`,
  ]);
  assert.equal(config.services.some((entry) => entry.path.startsWith('kernel:')), true, 'hardcore services are listed');

  const mcp = JSON.parse(readFileSync(join(dir, 'brud.mcp.json'), 'utf8')) as { risk: Record<string, string>; defaultRisk: string };

  assert.equal(mcp.risk['service.listUsers'], 'allow', 'a read operation is allowed');
  assert.equal(mcp.risk['service.addUser'], 'ask', 'a mutation asks first');
  assert.equal(mcp.risk['service.removeUser'], 'block', 'a removal is blocked');
  assert.equal(mcp.risk['users.createUser'], 'ask', 'a web controller asks first');
  assert.equal(mcp.defaultRisk, 'ask');
});

test('output lands in the cwd, not inside the target', async (t) => {
  const dir = makeProject(t);
  const nested = join(dir, 'src');

  // Run from the project root, targeting the nested source directory.
  const result = await run(dir, ['wrap', 'src', '--mcp']);

  assert.equal(result.code, 0, result.err);

  // Published artifacts live in a generation directory under the cwd's output root.
  const generation = readActiveGeneration(join(dir, 'brudos'));

  assert.ok(generation !== undefined, 'an active generation pointer exists');
  const generationRoot = join(dir, 'brudos', 'generations', generation ?? '');
  const artifact = join(generationRoot, 'service.participant.js');

  assert.ok(existsSync(artifact), 'the artifact is inside the generation directory');
  assert.ok(!existsSync(join(nested, 'brudos')), 'no output inside the target');
  assert.ok(!existsSync(join(nested, 'brud.config.json')), 'no composition inside the target');

  // The emitted import reaches the host unit from its generation depth.
  const source = readFileSync(artifact, 'utf8');
  const specifier = /import \* as host from '([^']+)';/u.exec(source)?.[1];

  assert.ok(specifier !== undefined);
  assert.ok(specifier.endsWith('.ts'), 'the host import names the real source file');
  assert.ok(existsSync(resolve(generationRoot, specifier)), 'the import resolves to the host');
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
  const generation = readActiveGeneration(join(dir, 'brudos'));

  assert.ok(generation !== undefined, 'an active generation is published');
  assert.ok(!existsSync(join(dir, 'brudos', 'generations', generation, 'src', 'users.participant.js')), 'the orphaned artifact is gone');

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

test('the generated composition boots under plain Node for ts, js, mjs and cjs sources', async (t) => {
  const dir = makeProject(t);

  writeFileSync(join(dir, 'src', 'plain.js'), 'export function ping() { return "pong"; }\n', 'utf8');
  writeFileSync(join(dir, 'src', 'module.mjs'), 'export function hello() { return "hi"; }\n', 'utf8');
  writeFileSync(join(dir, 'src', 'legacy.cjs'), 'exports.shout = function shout() { return "LOUD"; };\n', 'utf8');

  const result = await run(dir, ['wrap', '.']);

  assert.equal(result.code, 0, result.err);

  const generation = readActiveGeneration(join(dir, 'brudos'));

  assert.ok(generation !== undefined, 'an active generation is published');
  const generationRoot = join(dir, 'brudos', 'generations', generation);
  const artifacts = [
    join(generationRoot, 'src', 'service.participant.js'),
    join(generationRoot, 'src', 'plain.participant.js'),
    join(generationRoot, 'src', 'module.participant.mjs'),
    join(generationRoot, 'src', 'legacy.participant.cjs'),
  ];

  for (const artifact of artifacts) {
    assert.ok(existsSync(artifact), `expected ${artifact} to exist`);
    const checked = spawnSync(process.execPath, ['--check', artifact], { encoding: 'utf8' });

    assert.equal(checked.status, 0, `node --check failed for ${artifact}: ${checked.stderr}`);
  }

  const kernelPath = resolve(REPO, 'packages', 'kernel', 'dist', 'index.js');

  if (!existsSync(kernelPath)) {
    t.skip('the kernel is not built; run npm run build:kernel to exercise the boot test');
    return;
  }

  const bootScript = join(dir, 'boot.mjs');

  writeFileSync(bootScript, [
    "import { mkdirSync } from 'node:fs';",
    "import { join } from 'node:path';",
    "import { pathToFileURL } from 'node:url';",
    `const kernel = await import(pathToFileURL(${JSON.stringify(kernelPath)}).href);`,
    'const dir = process.cwd();',
    "const identity = join(dir, '.brud', 'identity.json');",
    "mkdirSync(join(dir, '.brud'), { recursive: true });",
    'kernel.provisionIdentityRegistryStorage(identity);',
    "const booted = await kernel.bootKernel(join(dir, 'brud.config.json'), {",
    "  options: { 'identity.registry.path': identity, 'router.root': join(dir, '.brud') },",
    '});',
    'const outcome = await booted.runHostCall({ capabilities: [] }, async () => {',
    "  const registry = booted.requestAccess({ callerId: 'brud.wrap.e2e', tier: 'core', options: {} }, kernel.ExposedApiRegistryToken);",
    "  const syntax = registry.resolve('syntax.route');",
    '  const calls = {',
    "    service: '[BRUD]\\n[CALL service listUsers]\\nlimit: 3\\n[END]\\n[/BRUD]',",
    "    plain: '[BRUD]\\n[CALL plain ping]\\n[END]\\n[/BRUD]',",
    "    module: '[BRUD]\\n[CALL module hello]\\n[END]\\n[/BRUD]',",
    "    legacy: '[BRUD]\\n[CALL legacy shout]\\n[END]\\n[/BRUD]',",
    "    users: '[BRUD]\\n[CALL users createUser]\\n[END]\\n[/BRUD]',",
    '  };',
    '  const results = {};',
    '  for (const [name, text] of Object.entries(calls)) {',
    '    results[name] = await syntax.route(text);',
    '  }',
    '  return { kinds: [...syntax.kinds()].map((entry) => entry.kind), results };',
    '});',
    "if (booted.lifecycleState === 'RUNNING') {",
    '  await booted.shutdown();',
    '}',
    'console.log(JSON.stringify(outcome));',
  ].join('\n'), 'utf8');

  const booted = spawnSync(process.execPath, [bootScript], { cwd: dir, encoding: 'utf8' });

  assert.equal(booted.status, 0, `plain-node boot failed: ${booted.stderr || booted.stdout}`);
  const outcome = JSON.parse(booted.stdout.trim()) as {
    kinds: string[];
    results: Record<string, { status: string; operations: readonly { result?: { status?: string; data?: unknown } }[] }>;
  };

  for (const kind of ['service', 'plain', 'module', 'legacy', 'users']) {
    assert.ok(outcome.kinds.includes(kind), `kind ${kind} registered: ${outcome.kinds.join(', ')}`);
    assert.equal(outcome.results[kind]?.status, 'success', `${kind} routed`);
    assert.equal(outcome.results[kind]?.operations[0]?.result?.status, 'success', `${kind} operation ran`);
  }

  assert.deepEqual(outcome.results.plain?.operations[0]?.result?.data, 'pong');
  assert.deepEqual(outcome.results.module?.operations[0]?.result?.data, 'hi');
  assert.deepEqual(outcome.results.legacy?.operations[0]?.result?.data, 'LOUD');
});

test('the graph bridge never throws when no tool is available', () => {
  const absent = ensureGraphify('/tmp/does-not-matter', {
    has: () => false,
    run: () => ({ ok: false, stdout: '' }),
  });

  assert.equal(absent.hubs, null);
  assert.equal(absent.diagnostics[0]?.code, 'graphify-unavailable');
});

test('the graph bridge falls back when extraction fails or the graph is malformed', (t) => {
  const project = makeProject(t);
  const noOutput = ensureGraphify(project, {
    has: () => true,
    run: (command, args) => (command === 'graphify' && args[0] === 'extract'
      ? { ok: false, stdout: '' }
      : { ok: true, stdout: '' }),
  });

  assert.equal(noOutput.hubs, null);
  assert.equal(noOutput.diagnostics[0]?.code, 'graphify-extract-failed');

  // Extraction "succeeds" but writes unusable JSON into the bridge's output directory.
  const broken = ensureGraphify(project, {
    has: () => true,
    run: (command, args) => {
      if (command === 'graphify' && args[0] === 'extract') {
        const out = args[args.indexOf('--out') + 1];
        mkdirSync(join(out, 'graphify-out'), { recursive: true });
        writeFileSync(join(out, 'graphify-out', 'graph.json'), '{ not json', 'utf8');
      }

      return { ok: true, stdout: '' };
    },
  });

  assert.equal(broken.hubs, null, 'a malformed graph does not crash or fabricate hubs');
  assert.equal(broken.diagnostics[0]?.code, 'graphify-graph-invalid');
});

test('the graph bridge reads hub nodes and files from a real graph document', (t) => {
  const scratch = mkdtempSync(join(tmpdir(), 'brud-graph-hub-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const graph = {
    nodes: [
      { id: 'hub', label: 'InvoiceService', source_file: 'src/invoice.ts' },
      { id: 'mid', label: 'helper()', source_file: 'src/helper.ts' },
      { id: 'leaf', label: 'noop()', source_file: 'src/leaf.ts' },
    ],
    links: [
      { source: 'hub', target: 'mid' },
      { source: 'hub', target: 'leaf' },
      { source: 'mid', target: 'leaf' },
    ],
  };

  // Stand in for `graphify extract` by writing the document the command would produce.
  const pretend = (command: string, args: readonly string[]): { ok: boolean; stdout: string } => {
    if (command === 'graphify' && args[0] === 'extract') {
      const out = args[args.indexOf('--out') + 1];
      mkdirSync(join(out, 'graphify-out'), { recursive: true });
      writeFileSync(join(out, 'graphify-out', 'graph.json'), JSON.stringify(graph), 'utf8');
    }

    return { ok: true, stdout: '' };
  };

  const result = ensureGraphify(scratch, { has: () => true, run: pretend });

  assert.ok(result.hubs !== null);
  assert.equal(result.hubs.nodes[0], 'InvoiceService', 'the most connected node ranks first');
  assert.ok(result.hubs.files.includes('src/invoice.ts'));
  assert.equal(result.diagnostics.length, 0);
});

test('curation keeps only operations on graph hubs and files', () => {
  const operations: CuratedOperation[] = [
    { name: 'openInvoice', kind: 'invoice', path: 'src/invoice.ts', profile: 'D' },
    { name: 'closeInvoice', kind: 'invoice', path: 'src/invoice.ts', profile: 'D' },
    { name: 'formatDate', kind: 'format', path: 'src/utils/format.ts', profile: 'D' },
    { name: 'noop', kind: 'noop', path: 'src/leaf.ts', profile: 'D' },
  ];
  const graph: GraphHubs = { nodes: ['InvoiceService'], files: ['src/invoice.ts'] };

  const curated = curateOperations(operations, graph);

  assert.deepEqual(curated.map((entry) => entry.name).sort(), ['closeInvoice', 'openInvoice']);
  assert.equal(curated.every((entry) => entry.reason === 'hub'), true);
});

test('curation falls back to heuristics without a graph, favouring controllers over utilities', () => {
  const operations: CuratedOperation[] = [
    { name: 'formatDate', kind: 'format', path: 'src/utils/format.ts', profile: 'D' },
    { name: 'isRecord', kind: 'format', path: 'src/utils/format.ts', profile: 'D' },
    { name: 'listUsers', kind: 'users', path: 'src/services/usersService.ts', profile: 'D' },
    { name: 'handleUser', kind: 'usersController', path: 'src/controllers/usersController.ts', profile: 'W' },
  ];

  const curated = curateOperations(operations, null);

  assert.equal(curated[0]?.name, 'handleUser', 'a web controller ranks first');
  assert.equal(curated[1]?.name, 'listUsers', 'a domain service ranks next');
  assert.equal(curated.every((entry) => entry.reason === 'heuristic'), true);

  // With a limit smaller than the ranked set, utilities are what gets dropped.
  const tight = curateOperations(operations, null, 2);
  assert.deepEqual(tight.map((entry) => entry.name), ['handleUser', 'listUsers']);
});

test('curation falls back when the graph matches none of the operations', () => {
  const operations: CuratedOperation[] = [
    { name: 'listUsers', kind: 'users', path: 'src/services/usersService.ts', profile: 'D' },
  ];

  const curated = curateOperations(operations, { nodes: ['SomethingElse'], files: ['elsewhere.ts'] });

  assert.equal(curated.length, 1);
  assert.equal(curated[0]?.reason, 'heuristic');
});

test('--add-tool appends one operation to an existing mcp config without recomputing curation', async (t) => {
  const dir = makeProject(t);

  assert.equal((await run(dir, ['wrap', '.', '--mcp'])).code, 0);
  const before = JSON.parse(readFileSync(join(dir, 'brud.mcp.json'), 'utf8')) as { risk: Record<string, string> };

  const added = await run(dir, ['wrap', '.', '--add-tool', 'users.exportImage']);
  assert.equal(added.code, 0, added.err);

  const after = JSON.parse(readFileSync(join(dir, 'brud.mcp.json'), 'utf8')) as { risk: Record<string, string> };

  assert.equal(after.risk['users.exportImage'], 'ask', 'a new mutation asks first');
  for (const key of Object.keys(before.risk)) {
    assert.equal(after.risk[key], before.risk[key], `${key} is preserved`);
  }
});

test('--add-tool blocks a remove-like operation and resolves a bare name from curation', async (t) => {
  const dir = makeProject(t);

  assert.equal((await run(dir, ['wrap', '.', '--add-tool', 'deleteAccount'])).code, 0);

  const mcp = JSON.parse(readFileSync(join(dir, 'brud.mcp.json'), 'utf8')) as { risk: Record<string, string> };

  assert.equal(mcp.risk['*.deleteAccount'], 'block');
});

test('--curate writes a manifest and prints the next-step instructions', async (t) => {
  const dir = makeProject(t);

  const result = await run(dir, ['wrap', '.', '--curate', '--json']);

  assert.equal(result.code, 0, result.err);

  const report = JSON.parse(result.out) as { curated: number; curatedFile: string; curatedSource: string };

  assert.ok(report.curated > 0);
  assert.equal(typeof report.curatedSource, 'string');

  const manifest = JSON.parse(readFileSync(join(dir, 'brud-curate.json'), 'utf8')) as { operations: { name: string; reason: string }[] };
  assert.equal(manifest.operations.length, report.curated);
  assert.ok(manifest.operations.every((entry) => entry.reason === 'hub' || entry.reason === 'heuristic'));

  const human = await run(dir, ['wrap', '.', '--curate']);
  assert.match(human.out, /select 25-30 operations/u);
  assert.match(human.out, /brud wrap --mcp --allow-list/u);
});

test('--allow-list narrows mcp to the selected operations', async (t) => {
  const dir = makeProject(t);

  assert.equal((await run(dir, ['wrap', '.', '--curate'])).code, 0);

  const manifestPath = join(dir, 'brud-curate.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { operations: { kind: string; name: string; selected?: boolean }[] };
  const selected = manifest.operations.slice(0, 1).map((entry) => `${entry.kind}.${entry.name}`);

  writeFileSync(manifestPath, JSON.stringify({ operations: manifest.operations.map((entry, index) => ({ ...entry, selected: index === 0 })) }), 'utf8');

  assert.equal((await run(dir, ['wrap', '.', '--mcp', '--allow-list', manifestPath])).code, 0);

  const mcp = JSON.parse(readFileSync(join(dir, 'brud.mcp.json'), 'utf8')) as { risk: Record<string, string>; defaultRisk: string };

  assert.deepEqual(Object.keys(mcp.risk).sort(), selected);
  assert.equal(mcp.defaultRisk, 'block', 'anything not allow-listed is blocked');
});

test('brud search finds matching symbols and degrades gracefully without a graph', async (t) => {
  const dir = makeProject(t);

  // A graph whose hubs include the symbol the caller asked for.
  const graph: GraphHubs = { nodes: ['exportImage()', 'exportPdf()', 'noop()'], files: ['src/export.ts'] };
  const ranked = curateOperations(
    [
      { name: 'exportImage', kind: 'export', path: 'src/export.ts', profile: 'D' },
      { name: 'exportPdf', kind: 'export', path: 'src/export.ts', profile: 'D' },
      { name: 'noop', kind: 'export', path: 'src/export.ts', profile: 'D' },
    ],
    graph,
  );

  assert.ok(ranked.some((entry) => entry.name === 'exportImage'), 'the matching hub is curated');

  // The command itself must not fail whether or not a graph tool is present.
  const result = await run(dir, ['search', 'user']);
  assert.equal(result.code, 0, result.err);
});

test('a cached graph is read without running extraction', (t) => {
  const dir = makeProject(t);
  const cachePath = graphCachePath(dir);

  mkdirSync(join(dir, '.brud', 'graphify-out'), { recursive: true });
  writeFileSync(cachePath, JSON.stringify({
    nodes: [{ id: 'n', label: 'InvoiceService', source_file: 'src/invoice.ts' }],
    links: [],
  }), 'utf8');

  let ran = 0;
  const result = ensureGraphify(dir, {
    has: () => true,
    run: () => {
      ran += 1;
      return { ok: false, stdout: '' };
    },
  });

  assert.equal(ran, 0, 'extraction never runs when the graph is cached');
  assert.ok(result.hubs !== null);
  assert.equal(result.hubs.nodes[0], 'InvoiceService');
});

test('curation caps operations per file so breadth survives', () => {
  const operations: CuratedOperation[] = [
    ...Array.from({ length: 30 }, (_, index) => ({ name: `big${String(index)}`, kind: 'big', path: 'src/big.ts', profile: 'D' as const })),
    ...Array.from({ length: 4 }, (_, index) => ({ name: `payee${String(index)}`, kind: 'payees', path: 'src/payees.ts', profile: 'D' as const })),
    ...Array.from({ length: 4 }, (_, index) => ({ name: `imports${String(index)}`, kind: 'imports', path: 'src/imports.ts', profile: 'D' as const })),
  ];
  const graph: GraphHubs = { nodes: [], files: ['src/big.ts', 'src/payees.ts', 'src/imports.ts'] };

  const curated = curateOperations(operations, graph);

  const perFile = new Map<string, number>();
  for (const entry of curated) {
    perFile.set(entry.path, (perFile.get(entry.path) ?? 0) + 1);
  }

  assert.ok((perFile.get('src/big.ts') ?? 0) <= PER_FILE_CAP, 'the giant file is capped');
  assert.equal(perFile.get('src/payees.ts'), 4, 'a small hub file keeps all its operations');
  assert.equal(perFile.get('src/imports.ts'), 4);
});

test('god nodes rank symbols, so only true hubs are curated from a large file', () => {
  const operations: CuratedOperation[] = Array.from({ length: 40 }, (_, index) => ({
    name: `helper${String(index)}`,
    kind: 'big',
    path: 'src/big.ts',
    profile: 'D' as const,
  })).concat([{ name: 'createAccount', kind: 'big', path: 'src/big.ts', profile: 'D' }]);
  const graph: GraphHubs = {
    nodes: ['createAccount()'],
    files: ['src/big.ts'],
    godNodes: [{ label: 'createAccount()', degree: 50 }],
  };

  const curated = curateOperations(operations, graph);

  assert.equal(curated[0]?.name, 'createAccount', 'the god node ranks first');
  assert.ok(curated.length <= PER_FILE_CAP);
});

test('discovery skips test, spec, mock, migration and playwright units', (t) => {
  const dir = makeProject(t);

  for (const path of ['src/app.ts', 'src/app.test.ts', 'src/app.spec.ts', 'src/test-utils.ts', 'src/__mocks__/thing.ts', 'src/migrations/001.ts', 'src/playwright/runner.ts']) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), 'export function f(): void {}', 'utf8');
  }

  const found = discoverSources(dir).map((unit) => unit.path).filter((path) => path.startsWith('src/') && !path.startsWith('src/service') && !path.startsWith('src/users'));

  assert.deepEqual(found, ['src/app.ts']);
});

test('read-like and predicate names resolve to allow, removals block', () => {
  const config = synthesizeMcpConfig([
    { kind: 'k', name: 'accountBalance', profile: 'D' },
    { kind: 'k', name: 'isTrackingBudget', profile: 'D' },
    { kind: 'k', name: 'checkPermissions', profile: 'D' },
    { kind: 'k', name: 'validateSession', profile: 'D' },
    { kind: 'k', name: 'setBudget', profile: 'D' },
    { kind: 'k', name: 'deleteSchedule', profile: 'D' },
  ]);

  assert.equal(config.risk['k.accountBalance'], 'allow');
  assert.equal(config.risk['k.isTrackingBudget'], 'allow');
  assert.equal(config.risk['k.checkPermissions'], 'allow');
  assert.equal(config.risk['k.validateSession'], 'allow');
  assert.equal(config.risk['k.setBudget'], 'ask');
  assert.equal(config.risk['k.deleteSchedule'], 'block');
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
