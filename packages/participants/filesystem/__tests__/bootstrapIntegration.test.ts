import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExposedApiRegistryToken } from '@brud/kernel';
import { bootTestKernel } from '@brud/sdk/testing';
import { WorkspaceViolationError } from '../internal/workspace/contracts/errors.js';
import type { BrudFileSystem } from '../orchestrator/BrudFileSystem.js';
import type { FileMutationEvent } from '../events/types.js';
import { FileSystemToken } from '../descriptor/tokens.js';
import { createFileSystemDescriptor } from '../descriptor/descriptor.js';

let root = '';

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'brud-bootstrap-integration-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function boot(t: { after(fn: () => Promise<void> | void): void }) {
  return bootTestKernel(
    t,
    [
      { path: new URL('../../workspace/src/participant.ts', import.meta.url).pathname, official: true },
      { path: new URL('../participant.ts', import.meta.url).pathname, official: true },
    ],
    { 'workspace.path': root },
  );
}

type Kernel = Awaited<ReturnType<typeof boot>>;

async function withFileSystem<T>(
  kernel: Kernel,
  run: (fileSystem: BrudFileSystem) => Promise<T> | T,
): Promise<T> {
  return kernel.runHostCall({ capabilities: ['fs:read', 'fs:write'] }, async () => {
    const registry = kernel.requestAccess(
      { callerId: 'test.host', tier: 'core', options: {} },
      ExposedApiRegistryToken,
    );
    const fileSystem = registry.resolve<BrudFileSystem>('brud.filesystem');

    assert.ok(fileSystem !== null, 'brud.filesystem must resolve');

    return run(fileSystem as unknown as BrudFileSystem);
  });
}

describe('BrudFileSystem descriptor and kernel bootstrap', () => {
  it('declares no token dependencies (givers are resolved through exposures)', () => {
    const descriptor = createFileSystemDescriptor();

    assert.equal(descriptor.token.id, FileSystemToken.id);
    assert.equal(descriptor.tier, 'core');
    assert.deepEqual(descriptor.dependencies, []);
    assert.deepEqual(
      descriptor.manifest.exposures.map((exposure) => exposure.name).sort(),
      ['brud.filesystem', 'brud.filesystem.journal'],
    );
  });

  it('boots with @brud/workspace and serves files through brud.filesystem', async (t) => {
    const kernel = await boot(t);

    await withFileSystem(kernel, async (fileSystem) => {
      assert.equal(fileSystem.workspaceRoot, root);

      await fileSystem.writeAtomic('src/index.ts', 'export const value = 1;\n');

      assert.equal(await fileSystem.readText('src/index.ts'), 'export const value = 1;\n');
    });
  });

  it('fails closed with a typed workspace error for out-of-bounds paths', async (t) => {
    const kernel = await boot(t);

    await withFileSystem(kernel, async (fileSystem) => {
      await assert.rejects(fileSystem.readFile('../outside.txt'), (error: unknown) => {
        assert.ok(error instanceof WorkspaceViolationError);
        assert.equal(error.code, 'WORKSPACE_PATH_VIOLATION');
        assert.equal(error.rule, 'TRAVERSAL');

        return true;
      });
      await assert.rejects(
        fileSystem.writeAtomic(`${root}-evil/secret.txt`, 'nope'),
        (error: unknown) => {
          assert.ok(error instanceof WorkspaceViolationError);
          assert.equal(error.rule, 'SIBLING_PREFIX');

          return true;
        },
      );
    });
  });

  it('publishes boot-wired mutation descriptors', async (t) => {
    const kernel = await boot(t);
    const events: FileMutationEvent[] = [];

    await withFileSystem(kernel, async (fileSystem) => {
      fileSystem.onMutation((event) => {
        events.push(event);
      });

      assert.equal(fileSystem.mutationJournal.enabled, true);

      await fileSystem.writeAtomic('src/history.ts', 'export const value = 2;\n');
    });

    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });

    const writeEvents = events.filter((event) => event.operation === 'write');

    assert.equal(writeEvents.length, 2);
    assert.equal(writeEvents[0]?.path, 'src/history.ts');
    assert.equal(writeEvents[0]?.previous.exists, false);
    assert.equal(typeof writeEvents[1]?.updated.sha256, 'string');
  });
});
