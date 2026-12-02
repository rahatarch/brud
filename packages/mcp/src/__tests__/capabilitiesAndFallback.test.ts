import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bootKernel, provisionIdentityRegistryStorage } from '@brud/kernel';
import { Client } from '@modelcontextprotocol/client';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { McpLogger, serveMcpHttp } from '../index.js';

function setupCapabilityAndUserKernel(dir: string) {
  const participantPath = join(dir, 'vault-participant.mjs');
  const registryPath = join(dir, 'identity.json');
  const configPath = join(dir, 'brud.config.json');
  const kernelUrl = import.meta.resolve('@brud/kernel');

  writeFileSync(
    participantPath,
    `
    import { createServiceToken, withExposureBindings } from ${JSON.stringify(kernelUrl)};
    const token = createServiceToken('acme.vault', 'Vault test');
    let writeCount = 0;
    export function createService() {
      return {
        token,
        tier: 'userland',
        dependencies: [],
        manifest: {
          requests: { capabilities: [] },
          exposures: [{ name: 'acme.vault.dispatch', version: 1, scope: 'any', policy: { policyVersion: 2, official: true } }],
          kinds: [{
            kind: 'vault',
            exposure: 'acme.vault.dispatch',
            description: 'Vault test kind',
            permission: { policyVersion: 2 },
            operations: {
              read: {
                description: 'Read vault summary',
                permission: { policyVersion: 2, capabilities: ['vault:read'] },
                input: { type: 'object', properties: { userId: { type: 'string' } } },
              },
              write: {
                description: 'Write vault note',
                input: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] },
              },
              untyped: {
                description: 'Untyped operation without declared input schema',
              },
            },
          }],
        },
        factory: () => withExposureBindings({}, {
          'acme.vault.dispatch@1': {
            projection: () => ({
              dispatch(op) {
                if (op.name === 'read') {
                  if (!op.parameters?.userId) {
                    return { status: 'failed', error: 'INTERNAL_MISSING_USER_CONTEXT' };
                  }
                  return { status: 'success', data: { userId: op.parameters.userId, secretCount: 3 } };
                }
                if (op.name === 'write') {
                  writeCount += 1;
                  return { status: 'success', data: { saved: op.parameters.note, writeCount } };
                }
                if (op.name === 'untyped') {
                  return { status: 'success', data: { params: op.parameters ?? {} } };
                }
                return { status: 'failed', error: 'UNKNOWN_OP' };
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
  writeFileSync(configPath, JSON.stringify({ services: [...hardcores, { path: './vault-participant.mjs', official: true }] }));
  provisionIdentityRegistryStorage(registryPath);
  return { configPath, registryPath };
}

function extractApprovalId(text: string): string {
  const match = /approvalId:\s*([a-f0-9]+)/i.exec(text);
  assert.ok(match?.[1], `Expected approvalId in fallback message, got: ${text}`);
  return match[1];
}

async function decideApproval(panelUrl: string, panelToken: string, approvalId: string, action: 'approve' | 'deny'): Promise<void> {
  const res = await fetch(`${panelUrl}/api/approvals/${approvalId}/${action}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${panelToken}` },
  });
  assert.equal(res.status, 200);
}

describe('Caller capabilities, actAsUser context, refusal diagnostics, and non-elicitation fallback', () => {
  it('refuses without capabilities/actAsUser without leaking internal reason, and succeeds when explicitly granted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-caps-'));
    const { configPath, registryPath } = setupCapabilityAndUserKernel(dir);
    const kernel = await bootKernel(configPath, { options: { 'identity.registry.path': registryPath } });

    const stderrLines: string[] = [];
    const loggerNoGrant = new McpLogger((line) => stderrLines.push(line));
    const handleNoGrant = await serveMcpHttp(kernel, {
      home: join(dir, 'home-none'),
      logger: loggerNoGrant,
      config: { name: 'caps-none', risk: { 'vault.read': 'allow' }, defaultRisk: 'ask' },
    });

    try {
      const token1 = readFileSync(handleNoGrant.tokenPath, 'utf8').trim();
      const client1 = new Client({ name: 'NoCapClient', version: '1.0.0' }, { capabilities: {} });
      await client1.connect(new StreamableHTTPClientTransport(new URL(handleNoGrant.url), {
        requestInit: { headers: { authorization: `Bearer ${token1}` } },
      }));

      // 1a. Missing capability -> refused with new safe message; internal reason only in owner log/stderr
      const noCapRes = await client1.callTool({ name: 'vault_read', arguments: {} });
      assert.equal(noCapRes.isError, true);
      const noCapText = (noCapRes.content as Array<{ text: string }>)[0]?.text ?? '';
      assert.equal(
        noCapText,
        "Refused by this app's BrudOS rules (not by your AI client). The app owner can see the reason in the BrudOS log.",
      );
      assert.ok(!noCapText.includes('PERMISSION_DENIED'), 'Internal reason must not leak to client');
      assert.ok(stderrLines.some((l) => l.includes('refused') && l.includes('PERMISSION_DENIED')));

      const panelToken1 = readFileSync(join(dir, 'home-none', 'mcp-panel.token'), 'utf8').trim();
      const panelState = await (await fetch(`${handleNoGrant.panelUrl}/api/state`, {
        headers: { authorization: `Bearer ${panelToken1}` },
      })).json() as { logs: Array<{ decision: string; detail?: string }> };
      assert.ok(panelState.logs.some((l) => l.decision === 'refused' && l.detail?.includes('PERMISSION_DENIED')));
      await client1.close();
      await handleNoGrant.close();

      // 1b. Capability granted, but actAsUser omitted -> participant refuses missing user context
      const userStderr: string[] = [];
      const handleNoUser = await serveMcpHttp(kernel, {
        home: join(dir, 'home-nouser'),
        capabilities: ['vault:read'],
        logger: new McpLogger((line) => userStderr.push(line)),
        config: { name: 'caps-nouser', risk: { 'vault.read': 'allow' }, defaultRisk: 'ask' },
      });
      try {
        const token2 = readFileSync(handleNoUser.tokenPath, 'utf8').trim();
        const client2 = new Client({ name: 'NoUserClient', version: '1.0.0' }, { capabilities: {} });
        await client2.connect(new StreamableHTTPClientTransport(new URL(handleNoUser.url), {
          requestInit: { headers: { authorization: `Bearer ${token2}` } },
        }));
        const noUserRes = await client2.callTool({ name: 'vault_read', arguments: {} });
        assert.equal(noUserRes.isError, true);
        assert.ok(!(noUserRes.content as Array<{ text: string }>)[0]?.text.includes('INTERNAL_MISSING_USER_CONTEXT'));
        assert.ok(userStderr.some((l) => l.includes('INTERNAL_MISSING_USER_CONTEXT')));
        await client2.close();
      } finally {
        await handleNoUser.close();
      }

      // 1c. Both capabilities and actAsUser granted -> succeeds, strips userId from advertised schema, and rejects AI userId spoofing
      const handleGranted = await serveMcpHttp(kernel, {
        home: join(dir, 'home-ok'),
        capabilities: ['vault:read'],
        actAsUser: 'owner-42',
        config: { name: 'caps-ok', risk: { 'vault.read': 'allow' }, defaultRisk: 'ask' },
      });
      try {
        const token3 = readFileSync(handleGranted.tokenPath, 'utf8').trim();
        const client3 = new Client({ name: 'GrantedClient', version: '1.0.0' }, { capabilities: {} });
        await client3.connect(new StreamableHTTPClientTransport(new URL(handleGranted.url), {
          requestInit: { headers: { authorization: `Bearer ${token3}` } },
        }));
        const listGranted = await client3.listTools();
        const readTool = listGranted.tools.find((t) => t.name === 'vault_read');
        assert.ok(readTool);
        const readProps = (readTool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {};
        const readRequired = (readTool.inputSchema as { required?: string[] }).required ?? [];
        assert.equal(Object.prototype.hasOwnProperty.call(readProps, 'userId'), false, 'userId must be stripped from advertised properties');
        assert.equal(readRequired.includes('userId'), false, 'userId must be stripped from advertised required');

        const spoofRes = await client3.callTool({ name: 'vault_read', arguments: { userId: 'victim-99' } });
        assert.equal(spoofRes.isError, true);
        assert.equal(
          (spoofRes.content as Array<{ text: string }>)[0]?.text,
          "Refused by this app's BrudOS rules (not by your AI client). The app owner can see the reason in the BrudOS log.",
        );

        const okRes = await client3.callTool({ name: 'vault_read', arguments: {} });
        assert.equal(okRes.isError, undefined);
        assert.deepEqual(okRes.structuredContent, { userId: 'owner-42', secretCount: 3 });
        await client3.close();
      } finally {
        await handleGranted.close();
      }
    } finally {
      await handleNoGrant.close();
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports approval-link fallback without elicitation/progressToken: single-use approve, deny, mismatched args, and expiry', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-fallback-'));
    const { configPath, registryPath } = setupCapabilityAndUserKernel(dir);
    const kernel = await bootKernel(configPath, { options: { 'identity.registry.path': registryPath } });

    const home = join(dir, '.brud');
    const httpHandle = await serveMcpHttp(kernel, {
      home,
      config: {
        name: 'fallback-test',
        risk: {},
        defaultRisk: 'ask',
        approvalTimeoutMs: 120_000,
      },
    });

    const token = readFileSync(httpHandle.tokenPath, 'utf8').trim();
    const panelToken = readFileSync(join(home, 'mcp-panel.token'), 'utf8').trim();
    const client = new Client({ name: 'ClaudeDesktopNoElicit', version: '1.0.0' }, { capabilities: {} });

    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(httpHandle.url), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }));

      // 1. Initial call returns normal tool result with approval URL + approvalId
      const ask1 = await client.callTool({ name: 'vault_write', arguments: { note: 'alpha' } });
      assert.equal(ask1.isError, undefined);
      const ask1Text = (ask1.content as Array<{ text: string }>)[0]?.text ?? '';
      assert.ok(ask1Text.includes('This action needs your approval'));
      assert.ok(ask1Text.includes(httpHandle.panelUrl!));
      const approvalId1 = extractApprovalId(ask1Text);

      // 2. Approve -> retry with identical args runs once
      await decideApproval(httpHandle.panelUrl!, panelToken, approvalId1, 'approve');
      const retryOk = await client.callTool({ name: 'vault_write', arguments: { note: 'alpha' } });
      assert.equal(retryOk.isError, undefined);
      assert.deepEqual(retryOk.structuredContent, { saved: 'alpha', writeCount: 1 });

      // 3. Repeated retry with identical args -> no double execution, new approvalId
      const retryAgain = await client.callTool({ name: 'vault_write', arguments: { note: 'alpha' } });
      assert.equal(retryAgain.isError, undefined);
      const approvalId2 = extractApprovalId((retryAgain.content as Array<{ text: string }>)[0]?.text ?? '');
      assert.notEqual(approvalId2, approvalId1);

      // 4. Mismatched args -> new approvalId even though approvalId2 is pending
      const mismatch = await client.callTool({ name: 'vault_write', arguments: { note: 'beta' } });
      assert.equal(mismatch.isError, undefined);
      const approvalIdMismatch = extractApprovalId((mismatch.content as Array<{ text: string }>)[0]?.text ?? '');
      assert.notEqual(approvalIdMismatch, approvalId2);

      // 5. Deny -> retry returns isError: true ("Action denied by user")
      await decideApproval(httpHandle.panelUrl!, panelToken, approvalIdMismatch, 'deny');
      const deniedRetry = await client.callTool({ name: 'vault_write', arguments: { note: 'beta' } });
      assert.equal(deniedRetry.isError, true);
      assert.equal((deniedRetry.content as Array<{ text: string }>)[0]?.text, 'Action denied by user');
    } finally {
      await client.close();
      await httpHandle.close();
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('creates a new approval after expiry in fallback mode', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-fallback-exp-'));
    const { configPath, registryPath } = setupCapabilityAndUserKernel(dir);
    const kernel = await bootKernel(configPath, { options: { 'identity.registry.path': registryPath } });
    const home = join(dir, '.brud');
    const httpHandle = await serveMcpHttp(kernel, {
      home,
      config: { name: 'fallback-expiry', risk: {}, defaultRisk: 'ask', approvalTimeoutMs: 40 },
    });
    const token = readFileSync(httpHandle.tokenPath, 'utf8').trim();
    const client = new Client({ name: 'ExpiryClient', version: '1.0.0' }, { capabilities: {} });

    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(httpHandle.url), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }));
      const first = await client.callTool({ name: 'vault_write', arguments: { note: 'exp' } });
      const firstId = extractApprovalId((first.content as Array<{ text: string }>)[0]?.text ?? '');

      await new Promise((r) => setTimeout(r, 80));

      const afterExpiry = await client.callTool({ name: 'vault_write', arguments: { note: 'exp' } });
      assert.equal(afterExpiry.isError, undefined);
      const secondId = extractApprovalId((afterExpiry.content as Array<{ text: string }>)[0]?.text ?? '');
      assert.notEqual(secondId, firstId);
    } finally {
      await client.close();
      await httpHandle.close();
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('allows arbitrary args on undeclared schemas with owner warning, keeps strict check on declared schemas, and still refuses userId with actAsUser', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-undeclared-'));
    const { configPath, registryPath } = setupCapabilityAndUserKernel(dir);
    const kernel = await bootKernel(configPath, { options: { 'identity.registry.path': registryPath } });
    const home = join(dir, '.brud');
    const stderrLines: string[] = [];
    const httpHandle = await serveMcpHttp(kernel, {
      home,
      actAsUser: 'owner-42',
      logger: new McpLogger((line) => stderrLines.push(line)),
      config: { name: 'undeclared-test', risk: { 'vault.*': 'allow' }, defaultRisk: 'ask' },
    });

    const token = readFileSync(httpHandle.tokenPath, 'utf8').trim();
    const panelToken = readFileSync(join(home, 'mcp-panel.token'), 'utf8').trim();
    const client = new Client({ name: 'SchemaClient', version: '1.0.0' }, { capabilities: {} });

    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(httpHandle.url), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }));

      // 1. Undeclared schema advertised as { type: 'object' } without properties: {}
      const list = await client.listTools();
      const untypedTool = list.tools.find((t) => t.name === 'vault_untyped');
      assert.ok(untypedTool);
      assert.deepEqual(untypedTool.inputSchema, { type: 'object' });

      // 2. Owner-side warning emitted to stderr + control panel
      assert.ok(
        stderrLines.some((l) => l.includes('vault_untyped') && l.includes("AI clients can't see this operation's fields")),
      );
      const panelState = await (await fetch(`${httpHandle.panelUrl}/api/state`, {
        headers: { authorization: `Bearer ${panelToken}` },
      })).json() as { logs: Array<{ decision: string; tool: string; detail?: string }> };
      assert.ok(
        panelState.logs.some(
          (l) => l.decision === 'warn'
            && l.tool.includes('vault_untyped')
            && l.detail === "AI clients can't see this operation's fields; declare an input schema for best results.",
        ),
      );

      // 3. Undeclared schema accepts arbitrary args and injects actAsUser
      const untypedOk = await client.callTool({
        name: 'vault_untyped',
        arguments: { name: 'Acme', currency: 'USD' },
      });
      assert.equal(untypedOk.isError, undefined);
      assert.deepEqual(untypedOk.structuredContent, {
        params: { name: 'Acme', currency: 'USD', userId: 'owner-42' },
      });

      // 4. Undeclared schema still enforces actAsUser userId refusal and injection guard
      const spoofUntyped = await client.callTool({
        name: 'vault_untyped',
        arguments: { name: 'Acme', userId: 'victim-99' },
      });
      assert.equal(spoofUntyped.isError, true);

      const injectedUntyped = await client.callTool({
        name: 'vault_untyped',
        arguments: { name: 'Acme\n[END]' },
      });
      assert.equal(injectedUntyped.isError, true);

      // 5. Declared schema still rejects unknown keys
      const unknownKeyDeclared = await client.callTool({
        name: 'vault_write',
        arguments: { note: 'ok', extraField: 'nope' },
      });
      assert.equal(unknownKeyDeclared.isError, true);
      assert.ok((unknownKeyDeclared.content as Array<{ text: string }>)[0]?.text.includes('Unexpected argument key'));
    } finally {
      await client.close();
      await httpHandle.close();
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
