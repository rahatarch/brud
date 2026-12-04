import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { DEFAULT_MCP_CONFIG } from '../config.js';
import type { KernelExecutor } from '../daemonBridge.js';
import { McpLogger } from '../logger.js';
import { acquireSharedPanel } from '../panelServer.js';
import { createBrudMcpServer } from '../server.js';

function createHarness(
  onElicit?: (message: string) => { action: 'accept'; content: { confirm: boolean } } | { action: 'decline' },
  autoFulfill = true,
) {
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
  const client = new Client(
    { name: 'M3MrtrTest', version: '1.0.0' },
    {
      capabilities: onElicit || !autoFulfill ? { elicitation: { form: {} } } : {},
      ...(!autoFulfill ? { inputRequired: { autoFulfill: false } } : {}),
    },
  );

  if (onElicit) {
    client.setRequestHandler('elicitation/create', async (req) => {
      const msg = (req.params as { message?: string }).message ?? '';
      return onElicit(msg);
    });
  }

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

describe('M3 MRTR in-chat approvals and live activity dashboard', () => {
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

  it('returns input_required on unconfirmed ask and completes on MRTR confirmation', async () => {
    const hManual = createHarness(undefined, false);
    await hManual.connect();
    try {
      const round1 = await hManual.client.callTool({
        name: 'note_create',
        arguments: { text: 'hello world', apiKey: 'secret-value-123' },
      });
      assert.equal(round1.isError, true);
      assert.equal(hManual.executed.length, 0);
      const pendingEntry = hManual.logger.list().at(-1);
      assert.equal(pendingEntry?.decision, 'pending_confirmation');
      assert.equal(pendingEntry?.args?.apiKey, '[REDACTED]');

      // Also supports explicit confirmation argument on retry
      const confirmedRes = await hManual.client.callTool({
        name: 'note_create',
        arguments: { text: 'hello world', confirmed: true },
      });
      assert.equal(confirmedRes.isError, undefined);
      assert.equal(hManual.executed.length, 1);
      assert.equal(hManual.logger.list().at(-1)?.decision, 'allowed');
    } finally {
      await hManual.close();
    }

    // Native 2026-07-28 MRTR auto-fulfillment via elicitation/create
    const prompts: string[] = [];
    const hElicit = createHarness((msg) => {
      prompts.push(msg);
      return { action: 'accept', content: { confirm: true } };
    });
    await hElicit.connect();
    try {
      const res = await hElicit.client.callTool({
        name: 'note_create',
        arguments: { text: 'via elicitation' },
      });
      assert.equal(res.isError, undefined);
      assert.equal(prompts.length, 1);
      assert.match(prompts[0]!, /requires confirmation/i);
      assert.equal(hElicit.executed.length, 1);
      assert.equal(hElicit.logger.list().map((e) => e.decision).includes('pending_confirmation'), true);
      assert.equal(hElicit.logger.list().at(-1)?.decision, 'allowed');
    } finally {
      await hElicit.close();
    }
  });

  it('rejects ask tools when user denies confirmation and logs as denied', async () => {
    const h = createHarness(() => ({ action: 'decline' }));
    await h.connect();
    try {
      const denied = await h.client.callTool({
        name: 'note_create',
        arguments: { text: 'never run' },
      });
      assert.equal(denied.isError, true);
      assert.equal((denied.content as Array<{ text: string }>)[0]?.text, 'Action denied by user.');
      assert.equal(h.executed.length, 0);
      assert.equal(h.logger.list().at(-1)?.decision, 'denied');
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
      assert.match(html, /BrudOS MCP Live Activity Feed/);
      assert.match(html, /\/api\/state/);
    } finally {
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});
