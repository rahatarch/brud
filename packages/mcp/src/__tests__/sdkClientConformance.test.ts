import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import {
  DEFAULT_MCP_CONFIG,
  McpLogger,
  acquireSharedPanel,
  createBrudMcpServer,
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

async function resolveApprovalViaPanelUrl(url: string, action: 'approve' | 'deny'): Promise<void> {
  const linkRes = await fetch(url);
  assert.equal(linkRes.status, 200);
  const setCookie = linkRes.headers.get('set-cookie') ?? '';
  const cookiePair = setCookie.split(';')[0] ?? '';
  const parsed = new URL(url);
  const approvalId = parsed.searchParams.get('id');
  const postRes = await fetch(`${parsed.origin}/api/approvals/${approvalId}/${action}`, {
    method: 'POST',
    headers: {
      cookie: cookiePair,
      origin: parsed.origin,
    },
  });
  assert.equal(postRes.status, 200);
}

describe('Independent @modelcontextprotocol/client conformance (2026-07-28 & legacy)', () => {
  it('runs allow and ask (approve + deny) on 2026-07-28 MRTR via @modelcontextprotocol/client', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-sdk-modern-'));
    const calls: string[] = [];
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createBrudMcpServer({
      config: DEFAULT_MCP_CONFIG,
      executor: createExecutor(calls),
      panel,
      logger,
    });
    const stdioHandle = serveStdio(() => server, { transport: serverTransport as never });

    let nextAction: 'approve' | 'deny' = 'approve';
    const client = new Client(
      { name: 'ConformanceModern', version: '1.0.0' },
      { capabilities: { elicitation: { url: {} } } },
    );
    client.setRequestHandler('elicitation/create', async (request) => {
      const url = (request.params as { url?: string }).url;
      assert.ok(url, 'Expected URL-mode elicitation');
      await resolveApprovalViaPanelUrl(url, nextAction);
      return { action: nextAction === 'approve' ? 'accept' : 'decline' };
    });

    try {
      await client.connect(clientTransport);
      assert.equal(client.getServerCapabilities()?.tools?.listChanged, true);

      const list = await client.listTools();
      assert.deepEqual(list.tools.map((t) => t.name), ['note_add', 'note_list']);

      const allowRes = await client.callTool({ name: 'note_list', arguments: {} });
      assert.equal(allowRes.isError, undefined);

      // MRTR ask -> approve -> succeeds
      nextAction = 'approve';
      const approvedRes = await client.callTool({ name: 'note_add', arguments: { text: 'mrtr approved' } });
      assert.equal(approvedRes.isError, undefined);
      assert.equal(calls.length, 2);

      // MRTR ask -> deny -> isError
      nextAction = 'deny';
      const deniedRes = await client.callTool({ name: 'note_add', arguments: { text: 'mrtr denied' } });
      assert.equal(deniedRes.isError, true);
      assert.equal(calls.length, 2);
    } finally {
      await client.close();
      await stdioHandle.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('runs allow and ask (approve + deny) on legacy 2025-11-25 via @modelcontextprotocol/client', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-sdk-legacy-'));
    const calls: string[] = [];
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createBrudMcpServer({
      config: DEFAULT_MCP_CONFIG,
      executor: createExecutor(calls),
      panel,
      logger,
    });
    const stdioHandle = serveStdio(() => server, { transport: serverTransport as never });

    let nextAction: 'approve' | 'deny' = 'approve';
    const client = new Client(
      { name: 'ConformanceLegacy', version: '1.0.0' },
      { capabilities: { elicitation: { url: {} } } },
    );
    client.setRequestHandler('elicitation/create', async (request) => {
      const url = (request.params as { url?: string }).url;
      assert.ok(url, 'Expected URL-mode elicitation in legacy shim');
      await resolveApprovalViaPanelUrl(url, nextAction);
      return { action: nextAction === 'approve' ? 'accept' : 'decline' };
    });

    try {
      await client.connect(clientTransport, { prior: { kind: 'legacy' } });
      const list = await client.listTools();
      assert.deepEqual(list.tools.map((t) => t.name), ['note_add', 'note_list']);

      // Legacy ask -> approve -> succeeds
      nextAction = 'approve';
      const approvedRes = await client.callTool({ name: 'note_add', arguments: { text: 'legacy approved' } });
      assert.equal(approvedRes.isError, undefined);
      assert.equal(calls.length, 1);

      // Legacy ask -> deny -> isError
      nextAction = 'deny';
      const deniedRes = await client.callTool({ name: 'note_add', arguments: { text: 'legacy denied' } });
      assert.equal(deniedRes.isError, true);
      assert.equal(calls.length, 1);
    } finally {
      await client.close();
      await stdioHandle.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});
