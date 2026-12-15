import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { graphifySearchPaths, type CommandRun, type CommandRunner } from './graphify.js';
import { agentPaths, runBrudAnalyze, runBrudGraphRead, runBrudJudgeSave } from './understand.js';

const GRAPH = {
  nodes: [
    { id: 'n1', label: 'InvoiceService', source_file: 'src/invoice.ts', _origin: 'ast', community: 7, _ts_fields: { x: 'y' } },
    { id: 'n2', label: 'openInvoice', source_file: 'src/invoice.ts', _origin: 'ast' },
    { id: 'n3', label: 'formatDate', source_file: 'src/utils.ts', _origin: 'ast' },
    { id: 'n4', label: 'noop', source_file: 'src/leaf.ts', _origin: 'ast' },
    { id: 'n5', label: 'Account', source_file: 'src/account.ts', _origin: 'ast' },
  ],
  links: [
    { source: 'n1', target: 'n2', relation: 'calls', confidence: 'EXTRACTED' },
    { source: 'n1', target: 'n3', relation: 'references', confidence: 'EXTRACTED' },
    { source: 'n2', target: 'n4', relation: 'calls', confidence: 'INFERRED' },
    { source: 'n5', target: 'n1', relation: 'imports', confidence: 'EXTRACTED' },
  ],
};

function fakeRunner(graph: unknown = GRAPH): { run: CommandRunner; extracts: () => number } {
  let extracts = 0;
  const run: CommandRunner = async (command, args): Promise<CommandRun> => {
    if (command !== 'graphify') {
      return { code: 1, stdout: '', stderr: 'not graphify' };
    }
    if (args[0] === '--version') {
      return { code: 0, stdout: 'graphify 0.9.0\n', stderr: '' };
    }
    if (args[0] === 'extract') {
      extracts += 1;
      const out = args[args.indexOf('--out') + 1]!;
      mkdirSync(join(out, 'graphify-out'), { recursive: true });
      writeFileSync(join(out, 'graphify-out', 'graph.json'), JSON.stringify(graph), 'utf8');
      return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 0, stdout: '', stderr: '' };
  };

  return { run, extracts: () => extracts };
}

function project(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'brud-agent-understand-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  for (const file of ['src/invoice.ts', 'src/utils.ts', 'src/leaf.ts', 'src/account.ts']) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), `export const ${file.replace(/\W/gu, '_')} = 1;\n`, 'utf8');
  }

  return dir;
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

test('brud_analyze compresses the graph and slices it into numbered groups', async (t) => {
  const dir = project(t);
  const fake = fakeRunner();
  const result = await runBrudAnalyze({ path: dir, groupSize: 2 }, { run: fake.run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.totalNodes, 5);
  assert.equal(result.totalEdges, 4);
  assert.equal(result.totalGroups, 3);
  assert.equal(result.groupSize, 2);
  assert.ok(existsSync(result.groupsPath));
  assert.ok(existsSync(result.manifestPath));
  assert.ok(result.graphPath.endsWith(join('.brudos', 'cache', 'graphify-out', 'graph.json')));

  const groups = readJson(result.groupsPath) as { groups: { serial: number; nodes: Record<string, unknown>[]; edges: unknown[] }[] };
  assert.deepEqual(groups.groups.map((group) => group.serial), [1, 2, 3]);
  for (const group of groups.groups) {
    assert.ok(group.nodes.length <= 2, 'group size is bounded');
  }

  const first = groups.groups[0]!.nodes[0]!;
  assert.deepEqual(Object.keys(first).sort(), ['degree', 'file', 'label'], 'only the compressed fields survive');
  assert.equal(groups.groups[0]!.nodes.find((node) => node.label === 'InvoiceService')?.degree, 3);

  const manifest = readJson(result.manifestPath) as { groups: { serial: number; status: string }[] };
  assert.deepEqual(manifest.groups.map((group) => group.status), ['unread', 'unread', 'unread']);
});

test('brud_analyze rejects a non-positive group size', async (t) => {
  const dir = project(t);
  const result = await runBrudAnalyze({ path: dir, groupSize: 0 }, { run: fakeRunner().run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'INVALID_GROUP_SIZE');
});

test('brud_graph_read serves a group, marks it read, and bounds out-of-range groups', async (t) => {
  const dir = project(t);
  await runBrudAnalyze({ path: dir, groupSize: 2 }, { run: fakeRunner().run });

  const read = await runBrudGraphRead({ path: dir, group: 1 });
  assert.equal(read.ok, true, read.error?.message);
  assert.equal(read.status, 'read');
  assert.equal(read.totalGroups, 3);
  assert.equal(read.nodes.length, 2);
  assert.ok(read.edges.length > 0);

  const manifest = readJson(agentPaths(dir).manifestPath) as { groups: { serial: number; status: string }[] };
  assert.equal(manifest.groups.find((group) => group.serial === 1)?.status, 'read');

  const outOfRange = await runBrudGraphRead({ path: dir, group: 99 });
  assert.equal(outOfRange.ok, false);
  assert.equal(outOfRange.error?.code, 'GROUP_OUT_OF_RANGE');
  assert.match(outOfRange.error?.message ?? '', /Valid groups: 1\.\.3/u);
});

test('brud_graph_read with skip marks the group skipped and returns no payload', async (t) => {
  const dir = project(t);
  await runBrudAnalyze({ path: dir, groupSize: 2 }, { run: fakeRunner().run });

  const skipped = await runBrudGraphRead({ path: dir, group: 2, skip: true });
  assert.equal(skipped.ok, true, skipped.error?.message);
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.skipped, true);
  assert.deepEqual(skipped.nodes, []);
  assert.deepEqual(skipped.edges, []);

  const manifest = readJson(agentPaths(dir).manifestPath) as { groups: { serial: number; status: string }[] };
  assert.equal(manifest.groups.find((group) => group.serial === 2)?.status, 'skipped');
});

test('brud_judge_save refuses while a group is unread', async (t) => {
  const dir = project(t);
  await runBrudAnalyze({ path: dir, groupSize: 2 }, { run: fakeRunner().run });

  // Leave group 1 unread so the refusal names exactly it.
  assert.equal((await runBrudGraphRead({ path: dir, group: 2, skip: true })).ok, true);
  assert.equal((await runBrudGraphRead({ path: dir, group: 3, skip: true })).ok, true);

  const refused = await runBrudJudgeSave({
    path: dir,
    judgments: [{ operation: 'openInvoice', file: 'src/invoice.ts', decision: 'expose', reason: 'public API' }],
  });

  assert.equal(refused.ok, false);
  assert.equal(refused.error?.code, 'UNREAD_GROUPS');
  assert.equal(refused.error?.message, 'Group 1 not read. Read it or confirm the skip is intentional.');
  assert.equal(existsSync(agentPaths(dir).judgmentsPath), false);
});

test('brud_judge_save names every unread group', async (t) => {
  const dir = project(t);
  await runBrudAnalyze({ path: dir, groupSize: 2 }, { run: fakeRunner().run });

  const refused = await runBrudJudgeSave({ path: dir, judgments: [] });

  assert.equal(refused.ok, false);
  assert.equal(refused.error?.message, 'Groups 1, 2, 3 not read. Read them or confirm the skip is intentional.');
});

test('skipping every group satisfies the gate and saves judgments with hashes', async (t) => {
  const dir = project(t);
  await runBrudAnalyze({ path: dir, groupSize: 2 }, { run: fakeRunner().run });

  for (const group of [1, 2, 3]) {
    const skipped = await runBrudGraphRead({ path: dir, group, skip: true });
    assert.equal(skipped.ok, true, skipped.error?.message);
  }

  const saved = await runBrudJudgeSave({
    path: dir,
    judgments: [
      { operation: 'openInvoice', file: 'src/invoice.ts', decision: 'expose', reason: 'public API' },
      { operation: 'formatDate', file: 'src/utils.ts', decision: 'internal', reason: 'utility' },
    ],
  });

  assert.equal(saved.ok, true, saved.error?.message);
  assert.equal(saved.saved, 2);
  assert.deepEqual(saved.refused, []);

  const document = readJson(saved.judgmentsPath) as { judgments: { operation: string; file: string; decision: string; reason: string; hash: string }[] };
  assert.equal(document.judgments.length, 2);
  const invoice = document.judgments.find((entry) => entry.operation === 'openInvoice');
  assert.equal(invoice?.decision, 'expose');
  assert.equal(invoice?.reason, 'public API');
  assert.match(invoice?.hash ?? '', /^[a-f0-9]{64}$/u);
});

test('reading some groups and skipping the rest also satisfies the gate', async (t) => {
  const dir = project(t);
  await runBrudAnalyze({ path: dir, groupSize: 2 }, { run: fakeRunner().run });

  assert.equal((await runBrudGraphRead({ path: dir, group: 1 })).ok, true);
  assert.equal((await runBrudGraphRead({ path: dir, group: 2, skip: true })).ok, true);
  assert.equal((await runBrudGraphRead({ path: dir, group: 3, skip: true })).ok, true);

  const saved = await runBrudJudgeSave({
    path: dir,
    judgments: [{ operation: 'noop', file: 'src/leaf.ts', decision: 'skip' }],
  });

  assert.equal(saved.ok, true, saved.error?.message);
  assert.equal(saved.saved, 1);
});

test('brud_judge_save refuses a judgment whose file cannot be read', async (t) => {
  const dir = project(t);
  await runBrudAnalyze({ path: dir, groupSize: 2 }, { run: fakeRunner().run });
  for (const group of [1, 2, 3]) {
    await runBrudGraphRead({ path: dir, group, skip: true });
  }

  const saved = await runBrudJudgeSave({
    path: dir,
    judgments: [{ operation: 'ghost', file: 'src/missing.ts', decision: 'expose' }],
  });

  assert.equal(saved.ok, true, saved.error?.message);
  assert.equal(saved.saved, 0);
  assert.deepEqual(saved.refused, [{ operation: 'ghost', file: 'src/missing.ts', reason: 'FILE_NOT_READABLE' }]);
});

test('brud_judge_save refuses to run before analysis', async (t) => {
  const dir = project(t);

  const result = await runBrudJudgeSave({ path: dir, judgments: [] });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'NOT_ANALYZED');
});

function writeExtract(graph: unknown): (args: readonly string[]) => void {
  return (args) => {
    const out = args[args.indexOf('--out') + 1]!;
    mkdirSync(join(out, 'graphify-out'), { recursive: true });
    writeFileSync(join(out, 'graphify-out', 'graph.json'), JSON.stringify(graph), 'utf8');
  };
}

test('brud_analyze installs graphify through pipx when it is missing', async (t) => {
  const dir = project(t);
  isolateHome(t);
  let installed = false;
  const extract = writeExtract(GRAPH);

  const run: CommandRunner = async (command, args): Promise<CommandRun> => {
    if (command === 'graphify' && args[0] === '--version') {
      return { code: installed ? 0 : 127, stdout: installed ? 'graphify 0.9.108\n' : '', stderr: '' };
    }
    if (command === 'pipx' && args[0] === '--version') {
      return { code: 0, stdout: '', stderr: '' };
    }
    if (command === 'pipx' && args[0] === 'install' && args[1] === 'graphifyy') {
      installed = true;
      return { code: 0, stdout: '', stderr: '' };
    }
    if (command === 'graphify' && args[0] === 'extract') {
      extract(args);
      return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 1, stdout: '', stderr: '' };
  };

  const result = await runBrudAnalyze({ path: dir, groupSize: 2 }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.graphify?.installedNow, true);
  assert.equal(result.graphify?.command, 'pipx install graphifyy');
  assert.equal(result.graphify?.version, 'graphify 0.9.108');
});

test('brud_analyze falls back to uv when pipx is unavailable', async (t) => {
  const dir = project(t);
  isolateHome(t);
  let installed = false;
  const extract = writeExtract(GRAPH);

  const run: CommandRunner = async (command, args): Promise<CommandRun> => {
    if (command === 'graphify' && args[0] === '--version') {
      return { code: installed ? 0 : 127, stdout: installed ? 'graphify 0.9.108\n' : '', stderr: '' };
    }
    if (command === 'pipx') {
      return { code: 127, stdout: '', stderr: 'no pipx' };
    }
    if (command === 'uv' && args[0] === '--version') {
      return { code: 0, stdout: '', stderr: '' };
    }
    if (command === 'uv' && args[0] === 'tool' && args[1] === 'install' && args[2] === 'graphifyy') {
      installed = true;
      return { code: 0, stdout: '', stderr: '' };
    }
    if (command === 'graphify' && args[0] === 'extract') {
      extract(args);
      return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 1, stdout: '', stderr: '' };
  };

  const result = await runBrudAnalyze({ path: dir, groupSize: 2 }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.graphify?.installedNow, true);
  assert.equal(result.graphify?.command, 'uv tool install graphifyy');
  assert.equal(result.graphify?.version, 'graphify 0.9.108');
});

test('brud_analyze reports GRAPHIFY_UNAVAILABLE when both installers fail', async (t) => {
  const dir = project(t);

  const run: CommandRunner = async (command, args): Promise<CommandRun> => {
    if (command === 'graphify') {
      return { code: 127, stdout: '', stderr: 'not found' };
    }
    if (command === 'pipx' && args[0] === '--version') {
      return { code: 0, stdout: '', stderr: '' };
    }
    if (command === 'pipx' && args[0] === 'install') {
      return { code: 1, stdout: '', stderr: 'pipx failed' };
    }
    if (command === 'uv' && args[0] === '--version') {
      return { code: 0, stdout: '', stderr: '' };
    }
    if (command === 'uv' && args[0] === 'tool') {
      return { code: 1, stdout: '', stderr: 'uv failed' };
    }
    return { code: 127, stdout: '', stderr: 'not found' };
  };

  const result = await runBrudAnalyze({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'GRAPHIFY_UNAVAILABLE');
  assert.match(result.error?.message ?? '', /pipx install graphifyy: exit 1/u);
  assert.match(result.error?.message ?? '', /uv tool install graphifyy: exit 1/u);
});

test('brud_analyze reports which installers were unavailable', async (t) => {
  const dir = project(t);

  const run: CommandRunner = async (): Promise<CommandRun> => ({ code: 127, stdout: '', stderr: 'not found' });
  const result = await runBrudAnalyze({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'GRAPHIFY_UNAVAILABLE');
  assert.match(result.error?.message ?? '', /pipx: not available/u);
  assert.match(result.error?.message ?? '', /uv: not available/u);
});

function isolateHome(t: TestContext): string {
  const home = mkdtempSync(join(tmpdir(), 'brud-home-'));
  const keys = ['HOME', 'PIPX_BIN_DIR', 'UV_TOOL_BIN_DIR', 'XDG_BIN_HOME'] as const;
  const saved: Record<string, string | undefined> = {};
  for (const key of keys) {
    saved[key] = process.env[key];
  }

  process.env.HOME = home;
  delete process.env.PIPX_BIN_DIR;
  delete process.env.UV_TOOL_BIN_DIR;
  delete process.env.XDG_BIN_HOME;

  t.after(() => {
    rmSync(home, { recursive: true, force: true });
    for (const key of keys) {
      const value = saved[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  return home;
}

test('brud_analyze resolves graphify from a known install dir after an install', async (t) => {
  const dir = project(t);
  const home = isolateHome(t);
  const binDir = join(home, '.local', 'bin');
  const binary = join(binDir, process.platform === 'win32' ? 'graphify.exe' : 'graphify');

  const extract = writeExtract(GRAPH);
  const run: CommandRunner = async (command, args): Promise<CommandRun> => {
    if (command === 'graphify') {
      return { code: 127, stdout: '', stderr: 'not on PATH' };
    }
    if (command === binary && args[0] === '--version') {
      return { code: 0, stdout: 'graphify 0.9.108\n', stderr: '' };
    }
    if (command === 'pipx' && args[0] === '--version') {
      return { code: 0, stdout: '', stderr: '' };
    }
    if (command === 'pipx' && args[0] === 'install') {
      // The install puts the binary in a known directory but not on PATH.
      mkdirSync(binDir, { recursive: true });
      writeFileSync(binary, '', { mode: 0o755 });
      return { code: 0, stdout: '', stderr: '' };
    }
    if (args[0] === 'extract') {
      extract(args);
      return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 127, stdout: '', stderr: 'not found' };
  };

  const result = await runBrudAnalyze({ path: dir, groupSize: 2 }, { run });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.graphify?.installedNow, true);
  assert.equal(result.graphify?.command, 'pipx install graphifyy');
  assert.equal(result.graphify?.path, binary);
  assert.equal(result.graphify?.version, 'graphify 0.9.108');
});

test('brud_analyze names the directories searched when graphify is still missing', async (t) => {
  const dir = project(t);
  isolateHome(t);

  const run: CommandRunner = async (command, args): Promise<CommandRun> => {
    if (command === 'graphify') {
      return { code: 127, stdout: '', stderr: 'not on PATH' };
    }
    if (command === 'pipx' && args[0] === '--version') {
      return { code: 0, stdout: '', stderr: '' };
    }
    if (command === 'pipx' && args[0] === 'install') {
      return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 127, stdout: '', stderr: 'not found' };
  };

  const result = await runBrudAnalyze({ path: dir }, { run });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, 'GRAPHIFY_UNAVAILABLE');
  const message = result.error?.message ?? '';
  assert.match(message, /Searched:/u);
  for (const candidate of graphifySearchPaths()) {
    assert.ok(message.includes(candidate), `message names ${candidate}`);
  }
});
