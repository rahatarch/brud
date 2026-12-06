import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { bootKernel, provisionIdentityRegistryStorage } from '@brud/kernel';
import { Client } from '@modelcontextprotocol/client';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { ASK_CONFIRMATION_PREFIX, rotateOwnerTokenFile, serveMcpHttp } from '../index.js';

function setupKernelFiles(dir: string) {
  const participantPath = join(dir, 'cresco-ledger.mjs');
  const registryPath = join(dir, 'identity.json');
  const configPath = join(dir, 'brud.config.json');
  const kernelUrl = import.meta.resolve('@brud/kernel');

  writeFileSync(
    participantPath,
    `
    import { createServiceToken, withExposureBindings } from ${JSON.stringify(kernelUrl)};
    const token = createServiceToken('acme.ledger', 'Ledger test');
    const entries = ['init'];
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
            description: 'Ledger test kind',
            permission: { policyVersion: 2 },
            operations: {
              summary: { description: 'Read ledger summary' },
              add: { description: 'Add entry', input: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] } },
              void: { description: 'Blocked void operation' },
            },
          }],
        },
        factory: () => withExposureBindings({}, {
          'acme.ledger.dispatch@1': {
            projection: () => ({
              dispatch(op) {
                if (op.name === 'summary') return { status: 'success', data: { count: entries.length, entries: [...entries] } };
                if (op.name === 'add') {
                  entries.push(String(op.parameters.note ?? ''));
                  return { status: 'success', data: { added: op.parameters.note, count: entries.length } };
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
  writeFileSync(configPath, JSON.stringify({ services: [...hardcores, { path: './cresco-ledger.mjs', official: true }] }));
  provisionIdentityRegistryStorage(registryPath);
  return { configPath, registryPath };
}

describe('serveMcpHttp Streamable HTTP conformance with @modelcontextprotocol/client', () => {
  it('enforces auth/Origin and passes listTools (annotations + hidden block), allow, ask, and direct block refusal on a real kernel', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-http-'));
    const { configPath, registryPath } = setupKernelFiles(dir);
    const kernel = await bootKernel(configPath, { options: { 'identity.registry.path': registryPath } });

    const home = join(dir, '.brud');
    const handle = await serveMcpHttp(kernel, {
      home,
      config: {
        name: 'cresco-http-test',
        risk: { 'ledger.summary': 'allow', 'ledger.void': 'block' },
        defaultRisk: 'ask',
      },
    });

    try {
      assert.ok(handle.url.startsWith('http://127.0.0.1:'));
      assert.ok(handle.url.endsWith('/mcp'));
      const token = readFileSync(handle.tokenPath, 'utf8').trim();
      assert.ok(token.length >= 32);
      if (process.platform === 'win32') {
        const aclOut = execFileSync('icacls', [handle.tokenPath], { encoding: 'utf8' });
        const username = (process.env.USERNAME || userInfo().username).toLowerCase();
        const aceLines = aclOut
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.includes(':(') || l.includes(':\\'));
        const principalLines = aceLines.filter((l) => l.includes(':('));
        assert.ok(principalLines.length >= 1, `Expected at least one ACE line, got:\n${aclOut}`);
        for (const line of principalLines) {
          assert.ok(line.toLowerCase().includes(username), `Unexpected non-owner ACE on Windows token file: ${line}`);
        }
        assert.ok(!/everyone|builtin\\users|authenticated users/i.test(aclOut), `Inherited group ACE still present:\n${aclOut}`);
      } else {
        assert.equal(statSync(handle.tokenPath).mode & 0o777, 0o600);
      }

      // Missing/wrong token -> 401
      const noAuth = await fetch(handle.url, { method: 'POST', body: '{}' });
      assert.equal(noAuth.status, 401);
      const wrongAuth = await fetch(handle.url, {
        method: 'POST',
        headers: { authorization: 'Bearer wrong-token' },
        body: '{}',
      });
      assert.equal(wrongAuth.status, 401);

      // Foreign Origin -> 403
      const badOrigin = await fetch(handle.url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example' },
        body: '{}',
      });
      assert.equal(badOrigin.status, 403);

      // Conformance via @modelcontextprotocol/client StreamableHTTPClientTransport
      const transport = new StreamableHTTPClientTransport(new URL(handle.url), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      });
      const client = new Client({ name: 'Http2026Client', version: '1.0.0' }, { capabilities: {} });

      await client.connect(transport);
      const list = await client.listTools();
      // Blocked tool ledger_void is hidden from tools/list
      assert.deepEqual(list.tools.map((t) => t.name), ['ledger_add', 'ledger_summary']);
      assert.deepEqual(list.tools.find((t) => t.name === 'ledger_summary')?.annotations, {
        readOnlyHint: true,
        destructiveHint: false,
      });
      assert.deepEqual(list.tools.find((t) => t.name === 'ledger_add')?.annotations, {
        readOnlyHint: false,
        destructiveHint: true,
      });
      assert.ok(list.tools.find((t) => t.name === 'ledger_add')?.description?.startsWith(ASK_CONFIRMATION_PREFIX));

      // allow
      const summaryRes = await client.callTool({ name: 'ledger_summary', arguments: {} });
      assert.equal(summaryRes.isError, undefined);
      assert.deepEqual(summaryRes.structuredContent, { count: 1, entries: ['init'] });

      // ask executes directly through the standard pipeline without server-side elicitation
      const addRes = await client.callTool({ name: 'ledger_add', arguments: { note: 'direct' } });
      assert.equal(addRes.isError, undefined);
      assert.deepEqual(addRes.structuredContent, { added: 'direct', count: 2 });

      // block -> still refused if called directly
      const blockRes = await client.callTool({ name: 'ledger_void', arguments: {} });
      assert.equal(blockRes.isError, true);

      await client.close();
    } finally {
      await handle.close();
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists port and bearer token across restarts, fails clearly on EADDRINUSE, and rotates explicitly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-persist-'));
    const participantPath = join(dir, 'persist.mjs');
    const registryPath = join(dir, 'identity.json');
    const configPath = join(dir, 'brud.config.json');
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
              description: 'Persist test kind',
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
    writeFileSync(configPath, JSON.stringify({ services: [...hardcores, { path: './persist.mjs', official: true }] }));
    provisionIdentityRegistryStorage(registryPath);

    const kernel = await bootKernel(configPath, { options: { 'identity.registry.path': registryPath } });
    const home = join(dir, '.brud');

    let first = await serveMcpHttp(kernel, { home, risk: { 'persist.ping': 'allow' } } as never);
    try {
      const firstUrl = first.url;
      const firstToken = readFileSync(first.tokenPath, 'utf8').trim();

      // Starting a second instance while first still holds the persisted port fails clearly
      await assert.rejects(
        () => serveMcpHttp(kernel, { home }),
        /already in use/i,
      );

      await first.close();

      // Restarting on same home reuses the exact same URL & bearer token
      const second = await serveMcpHttp(kernel, { home, config: { name: 'persist-test', risk: { 'persist.ping': 'allow' } } });
      try {
        assert.equal(second.url, firstUrl);
        assert.equal(readFileSync(second.tokenPath, 'utf8').trim(), firstToken);

        const client = new Client({ name: 'PersistClient', version: '1.0.0' }, { capabilities: {} });
        await client.connect(new StreamableHTTPClientTransport(new URL(second.url), {
          requestInit: { headers: { authorization: `Bearer ${firstToken}` } },
        }));
        const res = await client.callTool({ name: 'persist_ping', arguments: {} });
        assert.equal(res.isError, undefined);
        await client.close();
      } finally {
        await second.close();
      }

      // Explicit rotation replaces the token
      const rotated = rotateOwnerTokenFile(first.tokenPath);
      assert.notEqual(rotated, firstToken);
      assert.equal(readFileSync(first.tokenPath, 'utf8').trim(), rotated);
    } finally {
      await first.close();
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
