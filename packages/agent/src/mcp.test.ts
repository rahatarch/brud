import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { runBrudInit, type BrudInitResult } from './brud-init.js';
import { handleLine, handleMessage, serveStdio } from './mcp.js';

function fakeResult(overrides: Partial<BrudInitResult> = {}): BrudInitResult {
  return {
    ok: true,
    alreadyInitialized: false,
    projectPath: '/tmp/demo',
    name: 'demo',
    kind: false,
    guest: false,
    language: null,
    packageManager: 'npm',
    install: false,
    configWritten: false,
    needsFinish: true,
    files: ['package.json'],
    phase: 'scaffolded',
    stateDir: '/tmp/demo/.brudos',
    createdAt: '2026-12-15T00:00:00.000Z',
    ...overrides,
  };
}

test('initialize reports the agent server identity', async () => {
  const response = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });

  assert.ok(response);
  const result = response.result as { protocolVersion: string; serverInfo: { name: string }; capabilities: { tools: unknown } };
  assert.equal(result.protocolVersion, '2025-06-18');
  assert.equal(result.serverInfo.name, 'brud-agent');
  assert.deepEqual(result.capabilities.tools, { listChanged: false });
});

test('tools/list advertises all twelve tools', async () => {
  const response = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });

  assert.ok(response);
  const tools = (response.result as {
    tools: { name: string; inputSchema: { required?: string[]; properties: Record<string, { type?: string; enum?: string[] }> } }[];
  }).tools;
  assert.deepEqual(tools.map((tool) => tool.name).sort(), [
    'brud_analyze',
    'brud_call',
    'brud_check',
    'brud_connect',
    'brud_doctor',
    'brud_graph_read',
    'brud_init',
    'brud_inspect',
    'brud_judge_save',
    'brud_list_exposed',
    'brud_verify',
    'brud_wrap',
  ]);

  const init = tools.find((tool) => tool.name === 'brud_init');
  assert.ok(init);
  assert.deepEqual(init.inputSchema.required, ['path']);
  assert.equal(init.inputSchema.properties.install.type, 'boolean');

  const analyze = tools.find((tool) => tool.name === 'brud_analyze');
  assert.ok(analyze);
  assert.deepEqual(analyze.inputSchema.required, ['path']);

  const read = tools.find((tool) => tool.name === 'brud_graph_read');
  assert.ok(read);
  assert.deepEqual(read.inputSchema.required, ['path', 'group']);

  const connect = tools.find((tool) => tool.name === 'brud_connect');
  assert.ok(connect);
  assert.deepEqual(connect.inputSchema.required, ['path', 'client']);
  assert.ok(connect.inputSchema.properties.client.enum?.includes('cursor'));
});

test('tools/call dispatches brud_inspect with capabilities', async () => {
  const seen: unknown[] = [];
  const response = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 23,
      method: 'tools/call',
      params: { name: 'brud_inspect', arguments: { path: '/tmp/demo', capabilities: ['vault:read'] } },
    },
    {
      runInspect: async (input) => {
        seen.push(input);
        return {
          ok: true,
          target: '/tmp/demo',
          configPath: '/tmp/demo/brud.config.json',
          participants: [{ id: 'demo.vault', tier: 'userland', initialized: true }],
          kinds: [{ kind: 'note' }],
          packages: [],
        };
      },
    },
  );

  assert.ok(response);
  const result = response.result as { structuredContent: { kinds: { kind: string }[] }; isError?: boolean };
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.kinds[0]?.kind, 'note');
  assert.deepEqual(seen, [{ path: '/tmp/demo', capabilities: ['vault:read'] }]);
});

test('tools/call dispatches brud_wrap and brud_list_exposed', async () => {
  const seen: unknown[] = [];
  const wrapped = await handleMessage(
    { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'brud_wrap', arguments: { path: '/tmp/demo' } } },
    {
      runWrap: async (input) => {
        seen.push(input);
        return {
          ok: true,
          target: '/tmp/demo',
          exposedCount: 2,
          noOp: false,
          allowListPath: '/tmp/demo/.brudos/wrap-allow-list.json',
          mcpConfigPath: '/tmp/demo/brud.mcp.json',
        };
      },
    },
  );

  assert.ok(wrapped);
  assert.equal((wrapped.result as { structuredContent: { exposedCount: number } }).structuredContent.exposedCount, 2);

  const listed = await handleMessage(
    { jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'brud_list_exposed', arguments: { path: '/tmp/demo' } } },
    {
      runListExposed: async (input) => {
        seen.push(input);
        return {
          ok: true,
          target: '/tmp/demo',
          mcpConfigPath: '/tmp/demo/brud.mcp.json',
          compositionPath: '/tmp/demo/brud.config.json',
          defaultRisk: 'ask',
          expose: [],
          hide: [],
          entries: [],
          composition: null,
        };
      },
    },
  );

  assert.ok(listed);
  assert.equal((listed.result as { structuredContent: { defaultRisk: string } }).structuredContent.defaultRisk, 'ask');
  assert.deepEqual(seen, [{ path: '/tmp/demo' }, { path: '/tmp/demo' }]);
});

test('tools/call dispatches brud_analyze with parsed arguments', async () => {
  const seen: unknown[] = [];
  const response = await handleMessage(
    { jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name: 'brud_analyze', arguments: { path: '/tmp/demo', groupSize: 10 } } },
    {
      runAnalyze: async (input) => {
        seen.push(input);
        return {
          ok: true,
          target: '/tmp/demo',
          graphPath: '/tmp/demo/.brudos/cache/graphify-out/graph.json',
          totalNodes: 5,
          totalEdges: 4,
          totalGroups: 1,
          groupSize: 10,
          groupsPath: '/tmp/demo/.brudos/graph/groups.json',
          manifestPath: '/tmp/demo/.brudos/graph/manifest.json',
        };
      },
    },
  );

  assert.ok(response);
  const result = response.result as { structuredContent: { totalGroups: number }; isError?: boolean };
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.totalGroups, 1);
  assert.deepEqual(seen, [{ path: '/tmp/demo', groupSize: 10 }]);
});

test('tools/call runs brud_init and returns structured content', async () => {
  const seen: unknown[] = [];
  const response = await handleMessage(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'brud_init', arguments: { path: '/tmp/demo', install: false } } },
    {
      runInit: async (input) => {
        seen.push(input);
        return fakeResult({ files: ['package.json', '.gitignore'] });
      },
    },
  );

  assert.ok(response);
  const result = response.result as { content: { type: string; text: string }[]; structuredContent: BrudInitResult; isError?: boolean };
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.name, 'demo');
  assert.equal(result.structuredContent.stateDir, '/tmp/demo/.brudos');
  assert.deepEqual(seen, [{ path: '/tmp/demo', install: false }]);
  assert.deepEqual(JSON.parse(result.content[0]!.text), result.structuredContent);
});

test('tools/call marks a failed init result as an error', async () => {
  const response = await handleMessage(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'brud_init', arguments: { path: '/tmp/demo' } } },
    {
      runInit: async () => fakeResult({
        ok: false,
        error: { code: 'PROJECT_NOT_EMPTY', message: 'not empty' },
      }),
    },
  );

  assert.ok(response);
  assert.equal((response.result as { isError?: boolean }).isError, true);
});

test('tools/call dispatches brud_check, brud_doctor, brud_call and brud_connect', async () => {
  const seen: { tool: string; input: unknown }[] = [];
  const response = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 30,
      method: 'tools/call',
      params: { name: 'brud_check', arguments: { path: '/tmp/demo', options: ['a=1'] } },
    },
    {
      runCheck: async (input) => {
        seen.push({ tool: 'check', input });
        return { ok: true, target: '/tmp/demo', configPath: '/tmp/demo/brud.config.json', findings: [{ id: 'composition.parse', title: 'The composition parses', status: 'pass' }], cliExitCode: 0 };
      },
    },
  );

  assert.ok(response);
  const checked = response.result as { structuredContent: { findings: unknown[] }; isError?: boolean };
  assert.equal(checked.isError, undefined);
  assert.equal(checked.structuredContent.findings.length, 1);

  const doctor = await handleMessage(
    { jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'brud_doctor', arguments: { path: '/tmp/demo', home: '/tmp/home' } } },
    {
      runDoctor: async (input) => {
        seen.push({ tool: 'doctor', input });
        return { ok: true, target: '/tmp/demo', configPath: '/tmp/demo/brud.config.json', findings: [], cliExitCode: 0 };
      },
    },
  );
  assert.ok(doctor);
  assert.equal((doctor.result as { isError?: boolean }).isError, undefined);

  const call = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 32,
      method: 'tools/call',
      params: { name: 'brud_call', arguments: { path: '/tmp/demo', text: '[BRUD][/BRUD]', tier: 'ai', capabilities: ['c:read'] } },
    },
    {
      runCall: async (input) => {
        seen.push({ tool: 'call', input });
        return { ok: true, target: '/tmp/demo', configPath: '/tmp/demo/brud.config.json', status: 'success', operations: [], dispatched: 0, failed: 0 };
      },
    },
  );
  assert.ok(call);
  assert.equal((call.result as { isError?: boolean }).isError, undefined);

  const connect = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 33,
      method: 'tools/call',
      params: { name: 'brud_connect', arguments: { path: '/tmp/demo', client: 'cursor', configFile: '/tmp/mcp.json' } },
    },
    {
      runConnect: async (input) => {
        seen.push({ tool: 'connect', input });
        return { ok: true, target: '/tmp/demo', client: 'cursor', mode: 'stdio', serverName: 'brud', configPath: '/tmp/mcp.json' };
      },
    },
  );
  assert.ok(connect);
  const connected = connect.result as { structuredContent: { configPath: string }; isError?: boolean };
  assert.equal(connected.isError, undefined);
  assert.equal(connected.structuredContent.configPath, '/tmp/mcp.json');

  assert.deepEqual(seen, [
    { tool: 'check', input: { path: '/tmp/demo', options: ['a=1'] } },
    { tool: 'doctor', input: { path: '/tmp/demo', home: '/tmp/home' } },
    { tool: 'call', input: { path: '/tmp/demo', text: '[BRUD][/BRUD]', tier: 'ai', capabilities: ['c:read'] } },
    { tool: 'connect', input: { path: '/tmp/demo', client: 'cursor', configFile: '/tmp/mcp.json' } },
  ]);
});

test('tools/call rejects missing call text and invalid connect clients', async () => {
  const noText = await handleMessage(
    { jsonrpc: '2.0', id: 34, method: 'tools/call', params: { name: 'brud_call', arguments: { path: '/tmp/demo' } } },
  );
  assert.ok(noText);
  assert.equal((noText.result as { isError?: boolean }).isError, true);

  const badClient = await handleMessage(
    { jsonrpc: '2.0', id: 35, method: 'tools/call', params: { name: 'brud_connect', arguments: { path: '/tmp/demo', client: 'nope' } } },
  );
  assert.ok(badClient);
  assert.equal((badClient.result as { isError?: boolean }).isError, true);
});

test('tools/call dispatches brud_verify', async () => {
  const seen: unknown[] = [];
  const response = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 36,
      method: 'tools/call',
      params: { name: 'brud_verify', arguments: { path: '/tmp/demo', home: '/tmp/home', options: ['a=1'] } },
    },
    {
      runVerify: async (input) => {
        seen.push(input);
        return {
          ok: true,
          target: '/tmp/demo',
          configPath: '/tmp/demo/brud.config.json',
          verdict: 'pass',
          checks: {
            check: { ok: true, target: '/tmp/demo', configPath: '/tmp/demo/brud.config.json', findings: [] },
            doctor: { ok: true, target: '/tmp/demo', configPath: '/tmp/demo/brud.config.json', findings: [] },
          },
          failures: [],
        };
      },
    },
  );

  assert.ok(response);
  const result = response.result as { structuredContent: { verdict: string }; isError?: boolean };
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.verdict, 'pass');
  assert.deepEqual(seen, [{ path: '/tmp/demo', home: '/tmp/home', options: ['a=1'] }]);
});

test('tools/call rejects an unknown tool and missing arguments', async () => {
  const unknown = await handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  assert.ok(unknown);
  assert.equal((unknown.result as { isError?: boolean }).isError, true);

  const missing = await handleMessage({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'brud_init', arguments: {} } });
  assert.ok(missing);
  assert.equal((missing.result as { isError?: boolean }).isError, true);
});

test('unknown methods are JSON-RPC errors and notifications produce no response', async () => {
  const unknown = await handleMessage({ jsonrpc: '2.0', id: 7, method: 'no/such' });
  assert.equal(unknown?.error?.code, -32601);

  const notification = await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notification, null);
});

test('handleLine reports a parse error and serializes a valid request', async () => {
  const bad = await handleLine('{ not json');
  assert.ok(bad);
  assert.equal((JSON.parse(bad) as { error: { code: number } }).error.code, -32700);

  const good = await handleLine(JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'ping' }));
  assert.ok(good);
  assert.deepEqual(JSON.parse(good), { jsonrpc: '2.0', id: 8, result: {} });
});

test('serveStdio handles newline-delimited messages until input ends', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = '';

  output.on('data', (chunk: Buffer) => { written += chunk.toString('utf8'); });

  const done = serveStdio({ stdin: input, stdout: output });
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
  input.end();
  await done;

  const responses = written.trim().split('\n').map((line) => JSON.parse(line) as { id: number });
  assert.deepEqual(responses.map((response) => response.id), [1, 2]);
});

test('the exported default runner is callable', () => {
  assert.equal(typeof runBrudInit, 'function');
});
