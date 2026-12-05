import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import * as Protocol from '@brud/protocol';
import { connectToDaemon } from '../client/connectToDaemon.js';
import { spawnDaemon } from '../client/spawn.js';
import { resolveEndpoint } from '../lifecycle/endpoint.js';
import { isPidAlive } from '../lifecycle/lock.js';

const HARDCORES = ['identityRegistry', 'exposedApiRegistry', 'parser', 'router', 'wasmCage', 'events', 'interception']
  .map((name) => ({ path: `kernel:serviceModules/${name}.js`, official: true }));

async function stopSpawnedDaemon(home: string): Promise<void> {
  let endpoint;

  try {
    endpoint = await resolveEndpoint(home);
  } catch {
    return;
  }

  let pid: number;

  try {
    const metadata = JSON.parse(await readFile(endpoint.metaPath, 'utf8')) as { readonly pid?: unknown };
    if (typeof metadata.pid !== 'number' || !Number.isInteger(metadata.pid) || metadata.pid <= 0) {
      return;
    }
    pid = metadata.pid;
  } catch {
    return;
  }

  if (pid === process.pid) {
    return;
  }

  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return;
  }

  const deadline = Date.now() + 3_000;

  while (isPidAlive(pid) && Date.now() < deadline) {
    await new Promise<void>((resolveDelay) => {
      setTimeout(resolveDelay, 25);
    });
  }

  if (isPidAlive(pid)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // The process already exited.
    }
  }
}

describe('spawnDaemon composition override', () => {
  let root = '';
  let home = '';
  let composition = '';
  let previousRuntimeDir: string | undefined;

  before(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'brud-spawn-composition-')));
    previousRuntimeDir = process.env.BRUD_DAEMON_RUNTIME_DIR;
    process.env.BRUD_DAEMON_RUNTIME_DIR = join(root, 'runtime');
    home = join(root, 'home');
    composition = join(root, 'brud.config.json');
    await mkdir(home, { recursive: true });
    await writeFile(composition, JSON.stringify({ services: HARDCORES }, null, 2), 'utf8');
  });

  after(async () => {
    await stopSpawnedDaemon(home);

    if (previousRuntimeDir === undefined) {
      delete process.env.BRUD_DAEMON_RUNTIME_DIR;
    } else {
      process.env.BRUD_DAEMON_RUNTIME_DIR = previousRuntimeDir;
    }

    await rm(root, { recursive: true, force: true });
  });

  it('starts an empty-home daemon with --composition <path>', async () => {
    assert.equal(existsSync(join(home, 'daemon.json')), false);

    await spawnDaemon(home, { composition, timeoutMs: 15_000 });

    assert.equal(
      existsSync(join(home, 'daemon.json')),
      false,
      'the synthesized operator config stays in memory',
    );

    const client = await connectToDaemon({ home, tier: 'ui', spawnIfMissing: false });

    try {
      assert.ok(client.handshake !== undefined);
      const boot = await client.request<Protocol.KernelBootResult>(Protocol.KERNEL_BOOT, { options: {} });
      assert.equal(typeof boot.instance.instanceId, 'string');
    } finally {
      await client.close();
    }
  });
});
