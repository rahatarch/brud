import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  InMemoryTransport,
  PROTOCOL_VERSION_META_KEY,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import {
  DEFAULT_MCP_CONFIG,
  McpLogger,
  acquireSharedPanel,
  createBrudMcpServer,
  type KernelExecutor,
} from '../index.js';

function createMockExecutor(calls: string[]): KernelExecutor {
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
            delete: {
              description: 'Delete a note',
              input: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] },
            },
            refused: { description: 'Owner-refused op' },
          },
        },
      ];
    },
    async routeOne(text: string) {
      calls.push(text);
      if (text.includes('[CALL note refused]')) {
        return {
          ok: false,
          privateError: "Refused by this app's BrudOS rules (not by your AI client). The app owner can see the reason in the BrudOS log.",
          internalReason: 'POLICY_CAPABILITY_MISSING: note.secret',
        };
      }
      return { ok: true, value: { routed: true, items: ['milk'] } };
    },
    async close() {},
  };
}

describe('Dual-protocol MCP server, MRTR ask flow, private refusals, & stdout discipline', () => {
  it('supports 2026-07-28 server/discover, ttlMs/cacheScope, MRTR ask approve/deny, block, and clientInfo', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-proto-'));
    const calls: string[] = [];
    const logs: string[] = [];
    const logger = new McpLogger((line) => logs.push(line));
    const panel = await acquireSharedPanel({ home, logger });

    const server = createBrudMcpServer({
      config: {
        ...DEFAULT_MCP_CONFIG,
        risk: { 'note.delete': 'block', 'note.refused': 'allow' },
      },
      executor: createMockExecutor(calls),
      panel,
      logger,
    });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const responses: Array<Record<string, unknown>> = [];
    clientTransport.onmessage = (msg) => {
      responses.push(msg as unknown as Record<string, unknown>);
    };

    const stdioHandle = serveStdio(() => server, { transport: serverTransport });
    await clientTransport.start();

    const modernMeta = {
      [PROTOCOL_VERSION_META_KEY]: '2026-07-28',
      [CLIENT_CAPABILITIES_META_KEY]: { elicitation: { url: {} } },
      [CLIENT_INFO_META_KEY]: { name: 'Cursor', version: '1.0.0' },
    };

    try {
      // 1. 2026-07-28 server/discover
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: { _meta: modernMeta },
      } as never);

      // 2. tools/list includes ttlMs and cacheScope
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: { _meta: modernMeta },
      } as never);

      // 3. block tool never reaches kernel.route
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'note_delete',
          arguments: { id: 1 },
          _meta: modernMeta,
        },
      } as never);

      // 4. ask tool returns input_required + requestState
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'note_add',
          arguments: { text: 'buy milk' },
          _meta: modernMeta,
        },
      } as never);

      await new Promise((r) => setTimeout(r, 80));

      const discoverRes = responses.find((r) => r.id === 1)?.result as Record<string, unknown>;
      assert.ok(discoverRes);

      const listRes = responses.find((r) => r.id === 2)?.result as Record<string, unknown>;
      assert.equal(listRes.ttlMs, 2000);
      assert.equal(listRes.cacheScope, 'private');

      const blockRes = responses.find((r) => r.id === 3)?.result as Record<string, unknown>;
      assert.equal(blockRes.isError, true);
      assert.equal(calls.length, 0);

      const askRes = responses.find((r) => r.id === 4)?.result as Record<string, unknown>;
      assert.equal(askRes.resultType, 'input_required');
      const requestState = askRes.requestState;
      assert.ok(typeof requestState === 'string' && requestState.length > 0);

      // Approve in shared panel, then retry with inputResponses + requestState on params
      await panel.decideApproval(requestState, 'approved');
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'note_add',
          arguments: { text: 'buy milk' },
          requestState,
          inputResponses: { approval: { action: 'accept' } },
          _meta: modernMeta,
        },
      } as never);

      await new Promise((r) => setTimeout(r, 80));
      const approvedRes = responses.find((r) => r.id === 5)?.result as Record<string, unknown>;
      assert.equal(approvedRes.resultType, 'complete');
      assert.equal(calls.length, 1);
      assert.ok(logs.some((line) => line.includes('Cursor called note_add -> approved')));

      // 5. Private refusal hides internal reason from client
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'note_refused',
          arguments: {},
          _meta: modernMeta,
        },
      } as never);
      await new Promise((r) => setTimeout(r, 80));
      const refusedRes = responses.find((r) => r.id === 6)?.result as { content: Array<{ text: string }>; isError: boolean };
      assert.equal(refusedRes.isError, true);
      assert.equal(
        refusedRes.content[0]?.text,
        "Refused by this app's BrudOS rules (not by your AI client). The app owner can see the reason in the BrudOS log.",
      );
      assert.ok(!refusedRes.content[0]?.text.includes('POLICY_CAPABILITY_MISSING'));
    } finally {
      await stdioHandle.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('supports legacy 2025-11-25 initialize handshake and returns approval link fallback without elicitation/progressToken', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-legacy-'));
    const calls: string[] = [];
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });
    const server = createBrudMcpServer({
      config: DEFAULT_MCP_CONFIG,
      executor: createMockExecutor(calls),
      panel,
      logger,
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const responses: Array<Record<string, unknown>> = [];
    clientTransport.onmessage = (msg) => {
      responses.push(msg as unknown as Record<string, unknown>);
    };
    const stdioHandle = serveStdio(() => server, { transport: serverTransport });
    await clientTransport.start();

    try {
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'LegacyClient', version: '0.9' },
        },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      await clientTransport.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as never);
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'note_add', arguments: { text: 'hello' } },
      } as never);
      await new Promise((r) => setTimeout(r, 60));

      const initRes = responses.find((r) => r.id === 1)?.result as { protocolVersion?: string };
      assert.equal(initRes?.protocolVersion, '2025-11-25');

      const fallbackRes = responses.find((r) => r.id === 2)?.result as { isError?: boolean; content: Array<{ text: string }> };
      assert.equal(fallbackRes?.isError, undefined);
      assert.ok(fallbackRes?.content[0]?.text.includes('This action needs your approval'));
      assert.ok(fallbackRes?.content[0]?.text.includes('/approve?id='));
      assert.equal(calls.length, 0);
    } finally {
      await stdioHandle.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('supports MRTR deny & expiry retries, legacy 2025-06-18, legacy elicitation/create, progressToken fallback, and toolListChanged subscriptions', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-extra-'));
    const calls: string[] = [];
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    const server2026 = createBrudMcpServer({
      config: DEFAULT_MCP_CONFIG,
      executor: createMockExecutor(calls),
      panel,
      logger,
    });
    const [c26, s26] = InMemoryTransport.createLinkedPair();
    const res26: Array<Record<string, unknown>> = [];
    c26.onmessage = (m) => res26.push(m as unknown as Record<string, unknown>);
    const h26 = serveStdio(() => server2026, { transport: s26 });
    await c26.start();

    const modernMeta = {
      [PROTOCOL_VERSION_META_KEY]: '2026-07-28',
      [CLIENT_CAPABILITIES_META_KEY]: { elicitation: { url: {} } },
      [CLIENT_INFO_META_KEY]: { name: 'Cursor', version: '1.0.0' },
    };

    try {
      // MRTR deny retry
      await c26.send({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'note_add', arguments: { text: 'deny me' }, _meta: modernMeta },
      } as never);
      await new Promise((r) => setTimeout(r, 60));
      const reqStateDeny = (res26.find((r) => r.id === 10)?.result as Record<string, unknown>).requestState as string;
      await panel.decideApproval(reqStateDeny, 'denied');
      await c26.send({
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'note_add',
          arguments: { text: 'deny me' },
          requestState: reqStateDeny,
          inputResponses: { approval: { action: 'decline' } },
          _meta: modernMeta,
        },
      } as never);
      await new Promise((r) => setTimeout(r, 60));
      assert.equal((res26.find((r) => r.id === 11)?.result as { isError?: boolean }).isError, true);

      // subscriptions/listen notifications.toolsListChanged
      await c26.send({
        jsonrpc: '2.0',
        id: 12,
        method: 'subscriptions/listen',
        params: { notifications: { toolsListChanged: true }, _meta: modernMeta },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      await server2026.sendToolListChanged();
      await new Promise((r) => setTimeout(r, 40));
      assert.ok(res26.some((m) => m.method === 'notifications/tools/list_changed'));
    } finally {
      await h26.close();
    }

    // Legacy 2025-06-18 + elicitation/create + notifications/tools/list_changed
    const serverLegacy = createBrudMcpServer({
      config: DEFAULT_MCP_CONFIG,
      executor: createMockExecutor(calls),
      panel,
      logger,
    });
    const [cLeg, sLeg] = InMemoryTransport.createLinkedPair();
    const resLeg: Array<Record<string, unknown>> = [];
    cLeg.onmessage = (m) => resLeg.push(m as unknown as Record<string, unknown>);
    const hLeg = serveStdio(() => serverLegacy, { transport: sLeg });
    await cLeg.start();

    try {
      await cLeg.send({
        jsonrpc: '2.0',
        id: 20,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: { elicitation: { url: {} } },
          clientInfo: { name: 'OldClient', version: '0.6' },
        },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal((resLeg.find((r) => r.id === 20)?.result as { protocolVersion?: string }).protocolVersion, '2025-06-18');
      await cLeg.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as never);

      // Legacy notifications/tools/list_changed
      await serverLegacy.sendToolListChanged();
      await new Promise((r) => setTimeout(r, 40));
      assert.ok(resLeg.some((m) => m.method === 'notifications/tools/list_changed'));

      // Legacy elicitation/create
      await cLeg.send({
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: { name: 'note_add', arguments: { text: 'elicit me' } },
      } as never);
      await new Promise((r) => setTimeout(r, 60));
      const elicitReq = resLeg.find((m) => m.method === 'elicitation/create');
      assert.ok(elicitReq, 'Expected server-initiated elicitation/create for legacy client');
      // Respond to elicitation/create so legacy request resolves cleanly
      await cLeg.send({
        jsonrpc: '2.0',
        id: elicitReq.id,
        result: { action: 'decline' },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
    } finally {
      await hLeg.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }

    // Legacy progressToken fallback (no elicitation, with progressToken -> hold until approved)
    const homeProg = mkdtempSync(join(tmpdir(), 'brud-mcp-prog-'));
    const panelProg = await acquireSharedPanel({ home: homeProg, logger });
    const serverProg = createBrudMcpServer({
      config: DEFAULT_MCP_CONFIG,
      executor: createMockExecutor(calls),
      panel: panelProg,
      logger,
    });
    const [cProg, sProg] = InMemoryTransport.createLinkedPair();
    const resProg: Array<Record<string, unknown>> = [];
    cProg.onmessage = (m) => resProg.push(m as unknown as Record<string, unknown>);
    const hProg = serveStdio(() => serverProg, { transport: sProg });
    await cProg.start();

    try {
      await cProg.send({
        jsonrpc: '2.0',
        id: 30,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'ProgressClient', version: '1.0' },
        },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      await cProg.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as never);

      await cProg.send({
        jsonrpc: '2.0',
        id: 31,
        method: 'tools/call',
        params: {
          name: 'note_add',
          arguments: { text: 'with progress' },
          _meta: { progressToken: 'prog-1' },
        },
      } as never);
      await new Promise((r) => setTimeout(r, 60));

      const state = await panelProg.listState();
      const pending = state.approvals.find((a) => a.status === 'pending' && a.client === 'ProgressClient');
      assert.ok(pending, 'Expected pending approval for ProgressClient');
      await panelProg.decideApproval(pending.approvalId, 'approved');
      await new Promise((r) => setTimeout(r, 60));

      const progResult = resProg.find((r) => r.id === 31)?.result as { isError?: boolean };
      assert.equal(progResult?.isError, undefined);
    } finally {
      await hProg.close();
      await panelProg.close();
      rmSync(homeProg, { recursive: true, force: true });
    }
  });

  it('emits only valid JSON-RPC on stdout (strict stdout discipline)', async () => {
    const cliEntry = resolve(import.meta.dirname, '../../dist/cli.js');
    // Spawn a tiny Node script that imports serveMcp on a mock kernel over stdio
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
        import { serveStdio } from '@modelcontextprotocol/server/stdio';
        import { createBrudMcpServer, McpLogger, DEFAULT_MCP_CONFIG } from '${resolve(import.meta.dirname, '../../dist/index.js')}';
        const logger = new McpLogger();
        const handle = serveStdio(() => createBrudMcpServer({
          config: DEFAULT_MCP_CONFIG,
          executor: { listKinds: async () => [{ kind: 'note', operations: { list: {} } }], routeOne: async () => ({ ok: true, value: {} }), close: async () => {} },
          logger,
        }));
        setTimeout(() => void handle.close().then(() => process.exit(0)), 400);
        `,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    const stdoutChunks: Buffer[] = [];
    child.stdout.on('data', (c) => stdoutChunks.push(Buffer.from(c)));
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: {
          _meta: {
            [PROTOCOL_VERSION_META_KEY]: '2026-07-28',
            [CLIENT_CAPABILITIES_META_KEY]: {},
            [CLIENT_INFO_META_KEY]: { name: 'Test', version: '1' },
          },
        },
      })}\n`,
    );

    await new Promise<void>((resolveExit) => child.once('exit', () => resolveExit()));
    const stdoutText = Buffer.concat(stdoutChunks).toString('utf8').trim();
    assert.ok(stdoutText.length > 0, `Expected JSON-RPC output, got empty (cliEntry=${cliEntry})`);
    for (const line of stdoutText.split('\n')) {
      const parsed = JSON.parse(line) as { jsonrpc?: string };
      assert.equal(parsed.jsonrpc, '2.0');
    }
  });
});
