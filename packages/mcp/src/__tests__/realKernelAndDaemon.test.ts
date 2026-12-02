import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bootKernel, provisionIdentityRegistryStorage } from '@brud/kernel';
import {
  DaemonConnectionSetupError,
  createDaemonExecutor,
  createEmbeddedKernelExecutor,
  serializeBrudCall,
} from '../index.js';

const EXPECTED_REFUSAL =
  "Refused by this app's BrudOS rules (not by your AI client). The app owner can see the reason in the BrudOS log.";

describe('Real @brud/kernel@0.1.0 participant route-result & daemon error surfacing', () => {
  it('interprets real participant success, failed, and refused outcomes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brud-mcp-real-kernel-'));
    const participantPath = join(dir, 'real-shop.mjs');
    const registryPath = join(dir, 'identity.json');
    const configPath = join(dir, 'brud.config.json');

    const kernelUrl = import.meta.resolve('@brud/kernel');
    writeFileSync(
      participantPath,
      `
      import { createServiceToken, withExposureBindings } from ${JSON.stringify(kernelUrl)};
      const token = createServiceToken('acme.shop', 'Real shop participant');
      export function createService() {
        return {
          token,
          tier: 'userland',
          dependencies: [],
          manifest: {
            requests: { capabilities: [] },
            exposures: [{ name: 'acme.shop.dispatch', version: 1, scope: 'any', policy: { policyVersion: 2, official: true } }],
            kinds: [{
              kind: 'shop',
              exposure: 'acme.shop.dispatch',
              description: 'Shop actions',
              permission: { policyVersion: 2 },
              operations: {
                ping: { description: 'Succeed', input: { type: 'object', properties: { item: { type: 'string' } } } },
                boom: { description: 'Fail', input: { type: 'object', properties: {} } },
                secret: { description: 'Capability-gated', permission: { policyVersion: 2, callerClasses: ['kernel'] }, input: { type: 'object', properties: {} } },
              },
            }],
          },
          factory: () => withExposureBindings({}, {
            'acme.shop.dispatch@1': {
              projection: () => ({
                dispatch(op) {
                  if (op.name === 'ping') {
                    return { status: 'success', data: { ok: true, item: op.parameters.item ?? 'none' } };
                  }
                  return { status: 'failed', error: 'INTERNAL_BOOM: simulated failure' };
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
      JSON.stringify({ services: [...hardcores, { path: './real-shop.mjs', official: true }] }),
    );
    provisionIdentityRegistryStorage(registryPath);

    const kernel = await bootKernel(configPath, {
      options: { 'identity.registry.path': registryPath },
    });

    try {
      const executor = createEmbeddedKernelExecutor(kernel, []);
      const kinds = await executor.listKinds();
      assert.equal(kinds[0]?.kind, 'shop');

      // 1. Real participant status: 'success'
      const okOutcome = await executor.routeOne(serializeBrudCall('shop', 'ping', { item: 'widget' }));
      assert.equal(okOutcome.ok, true);
      assert.deepEqual(okOutcome.value, { ok: true, item: 'widget' });

      // 2. Real participant status: 'failed' -> private refusal message
      const failOutcome = await executor.routeOne(serializeBrudCall('shop', 'boom', {}));
      assert.equal(failOutcome.ok, false);
      assert.equal(failOutcome.privateError, EXPECTED_REFUSAL);
      assert.ok(failOutcome.internalReason?.includes('INTERNAL_BOOM'));

      // 3. Router capability refusal -> private refusal message
      const refusedOutcome = await executor.routeOne(serializeBrudCall('shop', 'secret', {}));
      assert.equal(refusedOutcome.ok, false);
      assert.equal(refusedOutcome.privateError, EXPECTED_REFUSAL);
    } finally {
      await kernel.shutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('surfaces actionable daemon.json error instead of waiting 5000ms for generic timeout', async () => {
    const emptyHome = mkdtempSync(join(tmpdir(), 'brud-mcp-nodmn-'));
    const start = Date.now();
    try {
      await assert.rejects(
        () => createDaemonExecutor({
          home: emptyHome,
          clientName: 'TestClient',
          spawnIfMissing: true,
        }),
        (err: unknown) => {
          assert.ok(err instanceof DaemonConnectionSetupError);
          assert.ok(err.message.includes('daemon.json'));
          return true;
        },
      );
      assert.ok(Date.now() - start < 2_000, 'Should fail immediately without waiting 5000ms');
    } finally {
      rmSync(emptyHome, { recursive: true, force: true });
    }
  });
});
