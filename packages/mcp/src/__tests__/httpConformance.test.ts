import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bootKernel, provisionIdentityRegistryStorage } from '@brud/kernel';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { rotateOwnerTokenFile, serveMcpHttp } from '../index.js';

async function resolveApprovalViaPanelUrl(url: string, action: 'approve' | 'deny'): Promise<void> {
  const linkRes = await fetch(url);
  assert.equal(linkRes.status, 200);
  const setCookie = linkRes.headers.get('set-cookie') ?? '';
  const cookiePair = setCookie.split(';')[0] ?? '';
  const parsed = new URL(url);
  const approvalId = parsed.searchParams.get('id');
  const postRes = await fetch(`${parsed.origin}/api/approvals/${approvalId}/${action}`, {
    method: 'POST',
    headers: { cookie: cookiePair, origin: parsed.origin },
  });
  assert.equal(postRes.status, 200);
}

describe('serveMcpHttp Streamable HTTP conformance with @modelcontextprotocol/client', () => {
  it('enforces auth/Origin and passes listTools, allow, ask (approve + deny), and block on a real kernel', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-http-'));
    const participantPath = join(dir, 'ledger.mjs');
    const registryPath = join(dir, 'identity.json');
    const configPath = join(dir, 'brud.config.json');

    const kernelUrl = import.meta.resolve('@brud/kernel');
    writeFileSync(
      participantPath,
      `
      import { createServiceToken, withExposureBindings } from ${JSON.stringify(kernelUrl)};
      const token = createServiceToken('acme.ledger', 'Ledger');
      const items = ['alpha'];
      export function createService() {
        return {
          token,
          tier: 'userland',
          dependencies: [],
          manifest: {
            requests: { capabilities: [] },
            exposures: [{ name: 'acme.ledger.dispatch', version: 1, scope: 'any', policy: { policyVersion: 2, official: true } }],
            kinds: [{
              kind: 'ledger',
              exposure: 'acme.ledger.dispatch',
              description: 'Ledger operations',
              permission: { policyVersion: 2 },
              operations: {
                summary: { description: 'Read summary' },
                add: { description: 'Add item', input: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
                void: { description: 'Void item' },
              },
            }],
          },
          factory: () => withExposureBindings({}, {
            'acme.ledger.dispatch@1': {
              projection: () => ({
                dispatch(op) {
                  if (op.name === 'summary') return { status: 'success', data: { count: items.length, items: [...items] } };
                  if (op.name === 'add') {
                    items.push(String(op.parameters.name ?? ''));
                    return { status: 'success', data: { added: op.parameters.name, count: items.length } };
                  }
                  return { status: 'success', data: { voided: true } };
                },
              }),
            },
          }),
        };
      }
      `,
    );

    const hardcores = ['identityRegistry', 'exposedApiRegistry', 'parser', 'router', 'wasmCage', 'events', 'interception']
      .map((name) => ({ path: `kernel:serviceModules/${name}.js`, official: true }));
    writeFileSync(
      configPath,
      JSON.stringify({ services: [...hardcores, { path: './ledger.mjs', official: true }] }),
    );
    provisionIdentityRegistryStorage(registryPath);

    const kernel = await bootKernel(configPath, {
      options: { 'identity.registry.path': registryPath },
    });

    const handle = await serveMcpHttp(kernel, {
      home: join(dir, '.brud'),
      config: {
        name: 'cresco-http-test',
        risk: { 'ledger.summary': 'allow', 'ledger.void': 'block' },
        defaultRisk: 'ask',
      },
    });

    try {
      const token = readFileSync(handle.tokenPath, 'utf8').trim();

      // 1. Missing/wrong bearer token -> 401
      const noTokenRes = await fetch(handle.url, { method: 'POST', body: '{}' });
      assert.equal(noTokenRes.status, 401);
      const badTokenRes = await fetch(handle.url, {
        method: 'POST',
        headers: { authorization: 'Bearer wrong-token' },
        body: '{}',
      });
      assert.equal(badTokenRes.status, 401);

      // 2. Foreign Origin -> 403
      const badOriginRes = await fetch(handle.url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          origin: 'https://evil.example',
        },
        body: '{}',
      });
      assert.equal(badOriginRes.status, 403);

      // 3. Connect @modelcontextprotocol/client over StreamableHTTPClientTransport (listTools, allow, block)
      const client = new Client(
        { name: 'HttpConformanceClient', version: '1.0.0' },
        { capabilities: { elicitation: { url: {} } } },
      );

      const transport = new StreamableHTTPClientTransport(new URL(handle.url), {
        requestInit: {
          headers: { authorization: `Bearer ${token}` },
        },
      });

      try {
        await client.connect(transport);
        const list = await client.listTools();
        assert.deepEqual(list.tools.map((t) => t.name), ['ledger_add', 'ledger_summary', 'ledger_void']);

        // allow
        const summaryRes = await client.callTool({ name: 'ledger_summary', arguments: {} });
        assert.equal(summaryRes.isError, undefined);
        assert.ok(JSON.stringify(summaryRes).includes('alpha'));

        // block
        const blockRes = await client.callTool({ name: 'ledger_void', arguments: {} });
        assert.equal(blockRes.isError, true);
      } finally {
        await client.close();
      }

      // 4. 2026-07-28 Streamable HTTP stateless MRTR (ask approve + ask deny)
      const callMrtr = async (name: string, action: 'approve' | 'deny') => {
        const first = await fetch(handle.url, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'MCP-Protocol-Version': '2026-07-28',
            'Mcp-Method': 'tools/call',
            'Mcp-Name': 'ledger_add',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 99,
            method: 'tools/call',
            params: {
              name: 'ledger_add',
              arguments: { name },
              _meta: {
                'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                'io.modelcontextprotocol/clientCapabilities': { elicitation: { url: {} } },
                'io.modelcontextprotocol/clientInfo': { name: 'Http2026Client', version: '1.0' },
              },
            },
          }),
        });
        assert.equal(first.status, 200);
        const firstJson = await first.json() as {
          result: { resultType: string; requestState: string; inputRequests: { approval: { params: { url: string } } } };
        };
        assert.equal(firstJson.result.resultType, 'input_required');
        await resolveApprovalViaPanelUrl(firstJson.result.inputRequests.approval.params.url, action);

        const retry = await fetch(handle.url, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'MCP-Protocol-Version': '2026-07-28',
            'Mcp-Method': 'tools/call',
            'Mcp-Name': 'ledger_add',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 100,
            method: 'tools/call',
            params: {
              name: 'ledger_add',
              arguments: { name },
              requestState: firstJson.result.requestState,
              inputResponses: { approval: { action: action === 'approve' ? 'accept' : 'decline' } },
              _meta: {
                'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                'io.modelcontextprotocol/clientCapabilities': { elicitation: { url: {} } },
                'io.modelcontextprotocol/clientInfo': { name: 'Http2026Client', version: '1.0' },
              },
            },
          }),
        });
        return retry.json() as Promise<{
          result: { resultType: string; isError?: boolean; structuredContent?: { added?: string } };
        }>;
      };

      const mrtrApproved = await callMrtr('delta', 'approve');
      assert.equal(mrtrApproved.result.resultType, 'complete');
      assert.equal(mrtrApproved.result.structuredContent?.added, 'delta');

      const mrtrDenied = await callMrtr('epsilon', 'deny');
      assert.equal(mrtrDenied.result.isError, true);
    } finally {
      await handle.close();
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists port and bearer token across restarts, fails clearly on EADDRINUSE, and rotates explicitly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-persist-'));
    const participantPath = join(dir, 'ledger.mjs');
    const registryPath = join(dir, 'identity.json');
    const configPath = join(dir, 'brud.config.json');
    const home = join(dir, '.brud');

    const kernelUrl = import.meta.resolve('@brud/kernel');
    writeFileSync(
      participantPath,
      `
      import { createServiceToken, withExposureBindings } from ${JSON.stringify(kernelUrl)};
      const token = createServiceToken('acme.persist', 'Persist test');
      export function createService() {
        return {
          token,
          tier: 'userland',
          dependencies: [],
          manifest: {
            requests: { capabilities: [] },
            exposures: [{ name: 'acme.persist.dispatch', version: 1, scope: 'any', policy: { policyVersion: 2, official: true } }],
            kinds: [{
              kind: 'persist',
              exposure: 'acme.persist.dispatch',
              permission: { policyVersion: 2 },
              operations: { ping: { description: 'Ping' } },
            }],
          },
          factory: () => withExposureBindings({}, {
            'acme.persist.dispatch@1': {
              projection: () => ({ dispatch: () => ({ status: 'success', data: { pong: true } }) }),
            },
          }),
        };
      }
      `,
    );
    const hardcores = ['identityRegistry', 'exposedApiRegistry', 'parser', 'router', 'wasmCage', 'events', 'interception']
      .map((name) => ({ path: `kernel:serviceModules/${name}.js`, official: true }));
    writeFileSync(configPath, JSON.stringify({ services: [...hardcores, { path: './ledger.mjs', official: true }] }));
    provisionIdentityRegistryStorage(registryPath);

    const kernel = await bootKernel(configPath, { options: { 'identity.registry.path': registryPath } });

    const persistConfig = { risk: { 'persist.ping': 'allow' as const } };

    try {
      // 1. First boot chooses ephemeral port & creates token
      const first = await serveMcpHttp(kernel, { home, panel: false, config: persistConfig });
      const firstUrl = first.url;
      const firstToken = readFileSync(first.tokenPath, 'utf8').trim();
      await first.close();

      // 2. Second boot reuses the exact same URL & bearer token
      const second = await serveMcpHttp(kernel, { home, panel: false, config: persistConfig });
      assert.equal(second.url, firstUrl);
      assert.equal(readFileSync(second.tokenPath, 'utf8').trim(), firstToken);

      const client = new Client({ name: 'PersistClient', version: '1.0' });
      await client.connect(new StreamableHTTPClientTransport(new URL(firstUrl), {
        requestInit: { headers: { authorization: `Bearer ${firstToken}`, connection: 'close' } },
      }));
      const res = await client.callTool({ name: 'persist_ping', arguments: {} });
      assert.equal(res.isError, undefined);
      await client.close();
      await second.close();

      // 3. Port already in use -> clear EADDRINUSE error
      const boundPort = Number(new URL(firstUrl).port);
      const blocker = createServer();
      await new Promise<void>((r) => blocker.listen(boundPort, '127.0.0.1', r));
      try {
        await assert.rejects(
          () => serveMcpHttp(kernel, { home, panel: false }),
          (err: Error) => err.message.includes(`port ${boundPort}`) && err.message.includes('already in use'),
        );
      } finally {
        await new Promise<void>((r) => blocker.close(() => r()));
      }

      // 4. Explicit rotation invalidates old token
      const rotatedToken = rotateOwnerTokenFile(first.tokenPath);
      assert.notEqual(rotatedToken, firstToken);
      const third = await serveMcpHttp(kernel, { home, panel: false, config: persistConfig });
      try {
        const oldAuth = await fetch(third.url, {
          method: 'POST',
          headers: { authorization: `Bearer ${firstToken}`, connection: 'close' },
          body: '{}',
        });
        assert.equal(oldAuth.status, 401);
      } finally {
        await third.close();
      }
    } finally {
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
