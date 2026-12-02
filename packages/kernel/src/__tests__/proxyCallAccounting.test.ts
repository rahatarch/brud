import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  bootKernel,
  ExposedApiRegistryToken,
  provisionIdentityRegistryStorage,
} from '@brud/kernel';

test('proxy method calls consume one rate-limit unit per invocation, not two', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'brud-proxy-accounting-'));
  try {
    const svcPath = join(dir, 'echo.mjs');
    const sdkPath = new URL('../../../sdk/dist/participant/index.js', import.meta.url).pathname;
    writeFileSync(
      svcPath,
      `
      import { defineParticipant } from '${sdkPath}';
      export const createService = defineParticipant({
        id: 'acme.echo',
        description: 'Echo',
        create: () => ({}),
        exposes: {
          'acme.echo': {
            version: 1,
            scope: 'any',
            handle: () => ({ ping: () => 'pong' }),
          },
        },
      });
      `,
    );

    const hardcores = ['identityRegistry', 'exposedApiRegistry', 'parser', 'router', 'wasmCage', 'events', 'interception']
      .map((n) => ({ path: `kernel:serviceModules/${n}.js`, official: true }));
    const cfgPath = join(dir, 'brud.config.json');
    writeFileSync(cfgPath, JSON.stringify({ services: [...hardcores, { path: svcPath, official: true }] }));
    const regPath = join(dir, 'identity.json');
    provisionIdentityRegistryStorage(regPath);

    const kernel = await bootKernel(cfgPath, { options: { 'identity.registry.path': regPath } });
    try {
      let count = 0;
      kernel.runHostCall({ capabilities: [] }, () => {
        const reg = kernel.requestAccess(
          { callerId: 'test.host', tier: 'core', options: {} },
          ExposedApiRegistryToken,
        );
        const echo = reg.resolve('acme.echo') as { ping(): string } | null;
        assert.ok(echo !== null);
        // With single-counting (1 resolve + 9000 invocations = 9001 <= 10,000), all 9,000 calls succeed.
        // Under double-counting, this would fail at call 4,999.
        for (let i = 0; i < 9000; i++) {
          assert.equal(echo.ping(), 'pong');
          count++;
        }
      });
      assert.equal(count, 9000);
    } finally {
      await kernel.shutdown();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
