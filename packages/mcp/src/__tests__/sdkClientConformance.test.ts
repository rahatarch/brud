import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import {
  ASK_CONFIRMATION_PREFIX,
  McpLogger,
  acquireSharedPanel,
  createBrudMcpServer,
  type BrudMcpConfig,
  type KernelExecutor,
} from '../index.js';

function createExecutor(calls: string[]): KernelExecutor {
  return {
    async listKinds() {
      return [
        {
          kind: 'note',
          description: 'Short notes',
          operations: {
            list: { description: 'List notes' },
            add: {
              description: 'Add a note',
              input: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
            },
            purge: { description: 'Blocked purge op' },
          },
        },
      ];
    },
    async routeOne(text: string) {
      calls.push(text);
      return { ok: true, value: { notes: ['alpha'], saved: true } };
    },
    async close() {},
  };
}

const TEST_CONFIG: BrudMcpConfig = {
  name: 'conformance-test',
  risk: { 'note.purge': 'block' },
  defaultRisk: 'ask',
  ttlMs: 2_000,
};

describe('Independent @modelcontextprotocol/client conformance (2026-07-28 & legacy)', () => {
  it('advertises annotations, hides blocked tools, executes allow and ask directly without approval URLs', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-sdk-modern-'));
    const calls: string[] = [];
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createBrudMcpServer({
      config: TEST_CONFIG,
      executor: createExecutor(calls),
      panel,
      logger,
    });
    const stdioHandle = serveStdio(() => server, { transport: serverTransport as never });
    const client = new Client({ name: 'ConformanceModern', version: '1.0.0' }, { capabilities: {} });

    try {
      await client.connect(clientTransport);
      assert.equal(client.getServerVersion()?.version, '0.0.1');
      assert.equal(client.getServerCapabilities()?.tools?.listChanged, true);

      const list = await client.listTools();
      assert.deepEqual(list.tools.map((t) => t.name), ['note_add', 'note_list']);

      const listTool = list.tools.find((t) => t.name === 'note_list');
      const addTool = list.tools.find((t) => t.name === 'note_add');
      assert.deepEqual(listTool?.annotations, { readOnlyHint: true, destructiveHint: false });
      assert.deepEqual(addTool?.annotations, { readOnlyHint: false, destructiveHint: true });
      assert.ok(addTool?.description?.startsWith(ASK_CONFIRMATION_PREFIX));
      assert.ok(!listTool?.description?.startsWith(ASK_CONFIRMATION_PREFIX));

      const allowRes = await client.callTool({ name: 'note_list', arguments: {} });
      assert.equal(allowRes.isError, undefined);
      assert.ok(!JSON.stringify(allowRes).includes('/approve'));

      const askRes = await client.callTool({ name: 'note_add', arguments: { text: 'direct ask' } });
      assert.equal(askRes.isError, undefined);
      assert.equal(calls.length, 2);
      assert.equal(logger.list().at(-1)?.decision, 'ask');

      // Direct call to hidden blocked tool is still refused
      const blockRes = await client.callTool({ name: 'note_purge', arguments: {} });
      assert.equal(blockRes.isError, true);
      assert.equal(calls.length, 2);
    } finally {
      await client.close();
      await stdioHandle.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('runs allow, ask, and block on legacy 2025-11-25 via @modelcontextprotocol/client', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-sdk-legacy-'));
    const calls: string[] = [];
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createBrudMcpServer({
      config: TEST_CONFIG,
      executor: createExecutor(calls),
      panel,
      logger,
    });
    const stdioHandle = serveStdio(() => server, { transport: serverTransport as never });
    const client = new Client({ name: 'ConformanceLegacy', version: '1.0.0' }, { capabilities: {} });

    try {
      await client.connect(clientTransport);

      const list = await client.listTools();
      assert.deepEqual(list.tools.map((t) => t.name), ['note_add', 'note_list']);

      const allowRes = await client.callTool({ name: 'note_list', arguments: {} });
      assert.equal(allowRes.isError, undefined);

      const askRes = await client.callTool({ name: 'note_add', arguments: { text: 'legacy direct' } });
      assert.equal(askRes.isError, undefined);
      assert.equal(calls.length, 2);
      assert.equal(logger.list().at(-1)?.decision, 'ask');

      const blockRes = await client.callTool({ name: 'note_purge', arguments: {} });
      assert.equal(blockRes.isError, true);
      assert.equal(calls.length, 2);
    } finally {
      await client.close();
      await stdioHandle.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});
