import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  InMemoryTransport,
  PROTOCOL_VERSION_META_KEY,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import {
  ASK_CONFIRMATION_PREFIX,
  DEFAULT_MCP_CONFIG,
  McpLogger,
  acquireSharedPanel,
  createBrudMcpServer,
  type BrudMcpConfig,
  type KernelExecutor,
} from '../index.js';

function createMockExecutor(calls: string[]): KernelExecutor {
  return {
    async listKinds() {
      return [
        {
          kind: 'note',
          description: 'Simple note kind',
          operations: {
            list: { description: 'List all notes' },
            add: {
              description: 'Add a note',
              input: {
                type: 'object',
                properties: { text: { type: 'string' } },
                required: ['text'],
              },
            },
            delete: {
              description: 'Delete a note',
              input: {
                type: 'object',
                properties: { id: { type: 'string' } },
                required: ['id'],
              },
            },
            refused: { description: 'Trigger kernel refusal' },
          },
        },
      ];
    },
    async routeOne(text: string) {
      calls.push(text);
      if (text.includes('refused')) {
        return {
          ok: false,
          privateError: "not allowed by this app's rules",
          internalReason: 'POLICY_CAPABILITY_MISSING: secret.admin',
        };
      }
      return { ok: true, value: { ok: true, routed: text } };
    },
    async close() {},
  };
}

describe('Dual-protocol MCP server, annotations, private refusals, & stdout discipline', () => {
  it('supports 2026-07-28 server/discover, ttlMs/cacheScope, annotations, hidden block, direct ask, and clientInfo', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-2026-'));
    const calls: string[] = [];
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    const config: BrudMcpConfig = {
      ...DEFAULT_MCP_CONFIG,
      name: 'notes-app',
      risk: { 'note.delete': 'block', 'note.refused': 'allow' },
      defaultRisk: 'ask',
    };

    const server = createBrudMcpServer({
      config,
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
      [CLIENT_CAPABILITIES_META_KEY]: { elicitation: { form: {} } },
      [CLIENT_INFO_META_KEY]: { name: 'ClaudeCode', version: '2.1.0' },
    };

    try {
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: { _meta: modernMeta },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      const discoverRes = responses.find((r) => r.id === 1)?.result as Record<string, unknown>;
      assert.ok(discoverRes);

      await clientTransport.send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: { _meta: modernMeta },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      const listRes = responses.find((r) => r.id === 2)?.result as {
        ttlMs?: number;
        cacheScope?: string;
        tools: Array<{
          name: string;
          description?: string;
          annotations?: { readOnlyHint: boolean; destructiveHint: boolean };
        }>;
      };
      assert.equal(listRes.ttlMs, 2_000);
      assert.equal(listRes.cacheScope, 'private');
      // Blocked tool note_delete is hidden from tools/list
      assert.deepEqual(listRes.tools.map((t) => t.name), ['note_add', 'note_list', 'note_refused']);
      assert.deepEqual(listRes.tools.find((t) => t.name === 'note_list')?.annotations, {
        readOnlyHint: true,
        destructiveHint: false,
      });
      assert.deepEqual(listRes.tools.find((t) => t.name === 'note_add')?.annotations, {
        readOnlyHint: false,
        destructiveHint: true,
      });
      assert.ok(listRes.tools.find((t) => t.name === 'note_add')?.description?.startsWith(ASK_CONFIRMATION_PREFIX));

      // allow executes immediately
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'note_list', arguments: {}, _meta: modernMeta },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      const allowRes = responses.find((r) => r.id === 3)?.result as { isError?: boolean };
      assert.equal(allowRes?.isError, undefined);
      assert.equal(calls.length, 1);

      // ask executes directly without a server-side elicitation round
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'note_add', arguments: { text: 'buy milk' }, _meta: modernMeta },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      const askRes = responses.find((r) => r.id === 4)?.result as {
        isError?: boolean;
        resultType?: string;
        inputRequests?: Record<string, unknown>;
        structuredContent?: Record<string, unknown>;
      };
      assert.equal(askRes?.isError, undefined);
      assert.equal(askRes?.resultType, 'complete');
      assert.equal(askRes?.inputRequests, undefined);
      assert.deepEqual(askRes?.structuredContent, { ok: true, routed: '[BRUD]\n[CALL note add]\ntext: buy milk\n[END]\n[/BRUD]' });
      assert.equal(calls.length, 2);
      assert.equal((await panel.listState()).logs.some((l) => l.tool === 'note_add' && l.decision === 'ask'), true);

      // block is still refused when called directly
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'note_delete', arguments: { id: '1' }, _meta: modernMeta },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      const blockRes = responses.find((r) => r.id === 5)?.result as { isError?: boolean; content: Array<{ text: string }> };
      assert.equal(blockRes?.isError, true);
      assert.equal(
        blockRes?.content[0]?.text,
        "not allowed by this app's rules",
      );
      assert.equal(calls.length, 2);

      // Private refusal does not leak internalReason to AI client, but logs it for the owner
      await clientTransport.send({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'note_refused', arguments: {}, _meta: modernMeta },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      const refusedRes = responses.find((r) => r.id === 6)?.result as { content: Array<{ text: string }>; isError: boolean };
      assert.equal(refusedRes.isError, true);
      assert.equal(
        refusedRes.content[0]?.text,
        "not allowed by this app's rules",
      );
      assert.ok(!refusedRes.content[0]?.text.includes('POLICY_CAPABILITY_MISSING'));

      const state = await panel.listState();
      assert.ok(state.logs.some((l) => l.client === 'ClaudeCode' && l.decision === 'refused' && l.detail?.includes('POLICY_CAPABILITY_MISSING')));
    } finally {
      await stdioHandle.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('supports legacy 2025-11-25 and 2025-06-18 initialize handshakes and toolListChanged subscriptions', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-legacy-'));
    const calls: string[] = [];
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    const server2026 = createBrudMcpServer({
      config: DEFAULT_MCP_CONFIG,
      executor: createMockExecutor(calls),
      panel,
      logger,
    });
    const [ct26, st26] = InMemoryTransport.createLinkedPair();
    const res26: Array<Record<string, unknown>> = [];
    ct26.onmessage = (msg) => { res26.push(msg as unknown as Record<string, unknown>); };
    const h26 = serveStdio(() => server2026, { transport: st26 });
    await ct26.start();

    const serverLegacy = createBrudMcpServer({
      config: DEFAULT_MCP_CONFIG,
      executor: createMockExecutor(calls),
      panel,
      logger,
    });
    const [ctLeg, stLeg] = InMemoryTransport.createLinkedPair();
    const resLeg: Array<Record<string, unknown>> = [];
    ctLeg.onmessage = (msg) => { resLeg.push(msg as unknown as Record<string, unknown>); };
    const hLeg = serveStdio(() => serverLegacy, { transport: stLeg });
    await ctLeg.start();

    try {
      const modernMeta26 = {
        [PROTOCOL_VERSION_META_KEY]: '2026-07-28',
        [CLIENT_CAPABILITIES_META_KEY]: {},
        [CLIENT_INFO_META_KEY]: { name: 'ModernClient', version: '1.0' },
      };
      await ct26.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: { _meta: modernMeta26 },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      await ct26.send({
        jsonrpc: '2.0',
        id: 2,
        method: 'subscriptions/listen',
        params: {
          notifications: { toolsListChanged: true },
          _meta: modernMeta26,
        },
      } as never);
      await new Promise((r) => setTimeout(r, 40));

      await server2026.sendToolListChanged();
      await new Promise((r) => setTimeout(r, 40));
      assert.ok(res26.some((m) => m.method === 'notifications/tools/list_changed'));

      await ctLeg.send({
        jsonrpc: '2.0',
        id: 10,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'OldCursor', version: '0.8' },
        },
      } as never);
      await new Promise((r) => setTimeout(r, 40));
      const initLeg = resLeg.find((r) => r.id === 10)?.result as { protocolVersion?: string };
      assert.equal(initLeg?.protocolVersion, '2025-06-18');
    } finally {
      await h26.close();
      await hLeg.close();
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('emits only valid JSON-RPC on stdout (strict stdout discipline)', async () => {
    const cliEntry = resolve(import.meta.dirname, '../../dist/cli.js');
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-stdout-'));
    const child = spawn(process.execPath, [cliEntry, '--home', dir], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const exitPromise = new Promise<void>((resolveExit) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolveExit();
        return;
      }
      child.once('exit', () => resolveExit());
    });

    let stdoutData = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutData += chunk.toString('utf8');
    });

    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: {},
      })}\n`,
    );

    await new Promise((r) => setTimeout(r, 400));
    if (child.exitCode === null) {
      child.kill('SIGTERM');
    }
    await exitPromise;
    rmSync(dir, { recursive: true, force: true });

    const lines = stdoutData.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const parsed = JSON.parse(line) as { jsonrpc?: string };
      assert.equal(parsed.jsonrpc, '2.0');
    }
  });
});
