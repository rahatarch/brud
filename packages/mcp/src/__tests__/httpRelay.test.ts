import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootKernel, provisionIdentityRegistryStorage } from '@brud/kernel';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { ASK_CONFIRMATION_PREFIX, serveMcpHttp } from '../index.js';

function setupRelayKernelFiles(dir: string) {
  const participantPath = join(dir, 'relay-ledger.mjs');
  const registryPath = join(dir, 'identity.json');
  const configPath = join(dir, 'brud.config.json');
  const kernelUrl = import.meta.resolve('@brud/kernel');

  writeFileSync(
    participantPath,
    `
    import { createServiceToken, withExposureBindings } from ${JSON.stringify(kernelUrl)};
    const token = createServiceToken('acme.relay', 'Relay test');
    const entries = ['seed'];
    export function createService() {
      return {
        token,
        tier: 'userland',
        dependencies: [],
        manifest: {
          requests: { capabilities: [] },
          exposures: [{ name: 'acme.relay.dispatch', version: 1, scope: 'any', policy: { policyVersion: 2, official: true } }],
          kinds: [{
            kind: 'relay',
            exposure: 'acme.relay.dispatch',
            description: 'Relay test kind',
            permission: { policyVersion: 2 },
            operations: {
              list: { description: 'List entries' },
              add: { description: 'Add entry', input: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
              drop: { description: 'Blocked op' },
            },
          }],
        },
        factory: () => withExposureBindings({}, {
          'acme.relay.dispatch@1': {
            projection: () => ({
              dispatch(op) {
                if (op.name === 'list') return { status: 'success', data: { entries: [...entries] } };
                if (op.name === 'add') {
                  entries.push(String(op.parameters.name ?? ''));
                  return { status: 'success', data: { added: op.parameters.name, count: entries.length } };
                }
                return { status: 'success', data: { dropped: true } };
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
  writeFileSync(configPath, JSON.stringify({ services: [...hardcores, { path: './relay-ledger.mjs', official: true }] }));
  provisionIdentityRegistryStorage(registryPath);
  return { configPath, registryPath };
}

describe('Stdio-to-Streamable-HTTP relay (startStdioHttpRelay)', () => {
  it('forwards listTools, allow, ask, direct block refusal, and survives app restart via @modelcontextprotocol/client', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-relay-'));
    const home = join(dir, '.brud');
    const { configPath, registryPath } = setupRelayKernelFiles(dir);
    const kernel = await bootKernel(configPath, { options: { 'identity.registry.path': registryPath } });

    let httpHandle = await serveMcpHttp(kernel, {
      home,
      config: {
        name: 'cresco-relay-test',
        risk: { 'relay.list': 'allow', 'relay.drop': 'block' },
        defaultRisk: 'ask',
      },
    });

    const relayEntry = pathToFileURL(resolve(import.meta.dirname, '../../dist/index.js')).href;
    const runnerScript = `
      import { startStdioHttpRelay } from ${JSON.stringify(relayEntry)};
      const relay = await startStdioHttpRelay({ url: ${JSON.stringify(httpHandle.url)}, home: ${JSON.stringify(home)}, appName: 'Cresco' });
      if (relay.exitedImmediately) process.exit(0);
      await relay.done;
    `;

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--input-type=module', '-e', runnerScript],
      cwd: tmpdir(),
      stderr: 'pipe',
    });

    const stderrChunks: Buffer[] = [];
    transport.stderr?.on('data', (c: Buffer | string) => stderrChunks.push(Buffer.from(c)));

    const client = new Client({ name: 'ClaudeDesktopRelayTest', version: '1.0.0' }, { capabilities: {} });
    const token = readFileSync(httpHandle.tokenPath, 'utf8').trim();

    try {
      await client.connect(transport);
      const list = await client.listTools();
      assert.deepEqual(list.tools.map((t) => t.name), ['relay_add', 'relay_list']);
      assert.ok(list.tools.find((t) => t.name === 'relay_add')?.description?.startsWith(ASK_CONFIRMATION_PREFIX));

      // allow
      const listRes = await client.callTool({ name: 'relay_list', arguments: {} });
      assert.equal(listRes.isError, undefined);
      assert.ok(JSON.stringify(listRes).includes('seed'));

      // ask executes directly through the relay without server-side elicitation
      const addRes = await client.callTool({ name: 'relay_add', arguments: { name: 'via-relay' } });
      assert.equal(addRes.isError, undefined);
      assert.ok(JSON.stringify(addRes).includes('via-relay'));

      // block -> direct call refused
      const blockRes = await client.callTool({ name: 'relay_drop', arguments: {} });
      assert.equal(blockRes.isError, true);

      // App restart survival: close & restart serveMcpHttp on the same home, next request still succeeds
      await httpHandle.close();
      httpHandle = await serveMcpHttp(kernel, {
        home,
        config: {
          name: 'cresco-relay-test',
          risk: { 'relay.list': 'allow', 'relay.drop': 'block' },
          defaultRisk: 'ask',
        },
      });

      const afterRestart = await client.callTool({ name: 'relay_list', arguments: {} });
      assert.equal(afterRestart.isError, undefined);
      assert.ok(JSON.stringify(afterRestart).includes('seed'));

      const stderrText = Buffer.concat(stderrChunks).toString('utf8');
      assert.ok(!stderrText.includes(token), 'Bearer token must never appear on stderr');
    } finally {
      await client.close();
      await httpHandle.close();
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints clear stderr message and exits cleanly when app is not running (no token/stdout leak)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-relay-down-'));
    const home = join(dir, '.brud');
    const relayEntry = pathToFileURL(resolve(import.meta.dirname, '../../dist/index.js')).href;
    const script = `
      import { startStdioHttpRelay } from ${JSON.stringify(relayEntry)};
      const relay = await startStdioHttpRelay({ url: 'http://127.0.0.1:1/mcp', home: ${JSON.stringify(home)}, appName: 'Cresco' });
      process.exit(relay.exitedImmediately ? 0 : 1);
    `;

    try {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
        cwd: tmpdir(),
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => { stdout += d.toString(); });
      child.stderr.on('data', (d) => { stderr += d.toString(); });

      const code = await new Promise<number | null>((resolveExit) => {
        child.once('exit', resolveExit);
      });

      assert.equal(code, 0);
      assert.equal(stdout.trim(), '');
      assert.ok(stderr.includes('Cresco is not running. Start Cresco first, then restart your MCP client.'), stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
