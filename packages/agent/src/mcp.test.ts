import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { runBrudInit, type BrudInitResult } from './brud-init.js';
import { BRUD_INIT_TOOL, handleLine, handleMessage, serveStdio } from './mcp.js';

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

test('tools/list advertises brud_init with a required path', async () => {
  const response = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });

  assert.ok(response);
  const tools = (response.result as { tools: typeof BRUD_INIT_TOOL[] }).tools;
  assert.equal(tools.length, 1);
  assert.equal(tools[0]!.name, 'brud_init');
  assert.deepEqual(tools[0]!.inputSchema.required, ['path']);
  assert.equal(tools[0]!.inputSchema.properties.install.type, 'boolean');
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
