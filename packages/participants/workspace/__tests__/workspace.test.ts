import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { ExposedApiRegistryToken } from '@brud/kernel';
import { bootTestKernel } from '@brud/sdk/testing';
import { WorkspaceAuthority, createService, type WorkspaceExposure } from '../src/participant.js';

test('WorkspaceAuthority requires a non-empty workspacePath', () => {
  assert.throws(() => new WorkspaceAuthority(''), /workspacePath/i);
  assert.throws(() => new WorkspaceAuthority('   '), /workspacePath/i);
});

test('WorkspaceAuthority resolves and exposes workspacePath and roots', () => {
  const auth = new WorkspaceAuthority('/tmp/my-project');
  assert.equal(auth.getWorkspacePath(), resolve('/tmp/my-project'));
  assert.deepEqual(auth.getRoots(), [resolve('/tmp/my-project')]);
});

test('boots inside real BrudKernel and exposes brud.workspace', async (t) => {
  const kernel = await bootTestKernel(
    t,
    [
      {
        path: new URL('../src/participant.ts', import.meta.url).pathname,
        official: true,
      },
    ],
    {
      'workspace.path': '/tmp/brud-workspace-test',
    },
  );

  kernel.runHostCall({ capabilities: [] }, () => {
    const registry = kernel.requestAccess(
      { callerId: 'test.caller', tier: 'core', options: {} },
      ExposedApiRegistryToken,
    );
    const handle = registry.resolve('brud.workspace') as WorkspaceExposure | null;
    assert.ok(handle !== null);
    assert.equal(handle.getWorkspacePath(), resolve('/tmp/brud-workspace-test'));
    assert.deepEqual(handle.getRoots(), [resolve('/tmp/brud-workspace-test')]);
  });
});
