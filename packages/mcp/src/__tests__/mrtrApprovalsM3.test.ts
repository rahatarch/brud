import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { DEFAULT_MCP_CONFIG } from '../config.js';
import { ASK_CONFIRMATION_PREFIX } from '../mapper.js';
import type { KernelExecutor } from '../daemonBridge.js';
import { McpLogger } from '../logger.js';
import { acquireSharedPanel } from '../panelServer.js';
import { createBrudMcpServer } from '../server.js';

function createHarness() {
  const executed: string[] = [];
  const logger = new McpLogger(() => {});
  const executor: KernelExecutor = {
    async listKinds() {
      return [
        {
          kind: 'note',
          description: 'Notes',
          operations: {
            list: { description: 'List notes', input: { type: 'object', properties: {} } },
            create: {
              description: 'Create a note',
              input: {
                type: 'object',
                properties: { text: { type: 'string' }, apiKey: { type: 'string' } },
                required: ['text'],
              },
            },
            purge: { description: 'Purge all notes', input: { type: 'object', properties: {} } },
          },
        },
      ];
    },
    async routeOne(text: string) {
      executed.push(text);
      return { ok: true, value: { saved: true } };
    },
    async close() {},
  };

  const server = createBrudMcpServer({
    config: {
      ...DEFAULT_MCP_CONFIG,
      risk: { 'note.list': 'allow', 'note.create': 'ask', 'note.purge': 'block' },
      defaultRisk: 'ask',
    },
    executor,
    logger,
  });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const stdioHandle = serveStdio(() => server, { transport: serverTransport as never });
  const client = new Client({ name: 'NativeConfirmationTest', version: '1.0.0' }, { capabilities: {} });

  return {
    client,
    logger,
    executed,
    async connect() {
      await client.connect(clientTransport);
    },
    async close() {
      await client.close();
      await stdioHandle.close();
    },
  };
}

describe('Native client confirmation for ask tools and live activity dashboard', () => {
  it('executes allow tools immediately and logs allow', async () => {
    const h = createHarness();
    await h.connect();
    try {
      const res = await h.client.callTool({ name: 'note_list', arguments: {} });
      assert.equal(res.isError, undefined);
      assert.deepEqual(res.structuredContent, { saved: true });
      assert.equal(h.executed.length, 1);
      assert.equal(h.logger.list().at(-1)?.decision, 'allow');
    } finally {
      await h.close();
    }
  });

  it('blocks block-risk tools without calling executor and logs as blocked', async () => {
    const h = createHarness();
    await h.connect();
    try {
      const res = await h.client.callTool({ name: 'note_purge', arguments: {} });
      assert.equal(res.isError, true);
      assert.equal((res.content as Array<{ text: string }>)[0]?.text, "not allowed by this app's rules");
      assert.equal(h.executed.length, 0);
      assert.equal(h.logger.list().at(-1)?.decision, 'blocked');
    } finally {
      await h.close();
    }
  });

  it('advertises ask tools with confirmation guidance and destructive annotations', async () => {
    const h = createHarness();
    await h.connect();
    try {
      const list = await h.client.listTools();
      const createTool = list.tools.find((t) => t.name === 'note_create');
      assert.equal(createTool?.description, `${ASK_CONFIRMATION_PREFIX}Create a note — Notes`);
      assert.deepEqual(createTool?.annotations, { readOnlyHint: false, destructiveHint: true });
    } finally {
      await h.close();
    }
  });

  it('executes ask tools directly without a server-side elicitation round and logs ask', async () => {
    const h = createHarness();
    await h.connect();
    try {
      const res = await h.client.callTool({
        name: 'note_create',
        arguments: { text: 'hello world', apiKey: 'secret-value-123' },
      });
      assert.equal(res.isError, undefined);
      assert.deepEqual(res.structuredContent, { saved: true });
      assert.equal(h.executed.length, 1);
      const entry = h.logger.list().at(-1);
      assert.equal(entry?.decision, 'ask');
      assert.equal(entry?.args?.apiKey, '[REDACTED]');
      assert.equal(h.logger.list().some((e) => e.decision === 'pending_confirmation'), false);
    } finally {
      await h.close();
    }
  });

  it('serves the token-protected live HTML activity dashboard on GET /', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-panel-html-'));
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    try {
      const unauth = await fetch(`${panel.baseUrl}/`);
      assert.equal(unauth.status, 401);

      const okRes = await fetch(`${panel.baseUrl}/?token=${encodeURIComponent(panel.bearerToken)}`);
      assert.equal(okRes.status, 200);
      assert.match(okRes.headers.get('content-type') ?? '', /text\/html/);
      const html = await okRes.text();
      assert.match(html, /MCP Live Activity Feed/);
      assert.match(html, /\/api\/state/);
    } finally {
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});
