import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Socket } from 'node:net';
import * as Protocol from '@brud/protocol';
import { connectToDaemon, DaemonAuthError, DaemonClient } from '../client/index.js';
import { connectSocket } from '../client/socket.js';
import { channelPrologue } from '../security/channel.js';
import {
  PeerCredentialError,
  verifyPeerCredentials,
  verifyWindowsPeer,
} from '../security/peerCredentials.js';
import { createDaemon, type RunningDaemon } from '../server/createDaemon.js';

let root = '';
let workspace = '';
let previousRuntimeDir: string | undefined;
let daemon: RunningDaemon | undefined;

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'brud-same-user-'));
  previousRuntimeDir = process.env.BRUD_DAEMON_RUNTIME_DIR;
  process.env.BRUD_DAEMON_RUNTIME_DIR = join(root, 'runtime');

  workspace = join(root, 'workspace');
  await mkdir(workspace, { recursive: true });
  await writeFile(join(workspace, 'brud.config.json'), JSON.stringify({ services: [] }));
  await writeFile(
    join(workspace, 'daemon.json'),
    JSON.stringify({
      composition: './brud.config.json',
      fixedOptions: {},
      clientOptions: [],
      principals: { ui: [], ai: [] },
    }),
  );

  daemon = await createDaemon({ home: workspace, expectedPeerPid: process.pid });
});

after(async () => {
  if (daemon !== undefined) {
    await daemon.shutdown();
  }
  if (previousRuntimeDir === undefined) {
    delete process.env.BRUD_DAEMON_RUNTIME_DIR;
  } else {
    process.env.BRUD_DAEMON_RUNTIME_DIR = previousRuntimeDir;
  }
  if (root) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('Same-user peer verification', () => {
  it('allows two concurrent valid-token clients from the same user to connect to one daemon', async () => {
    const [clientA, clientB] = await Promise.all([
      connectToDaemon({
        home: workspace,
        tier: 'ai',
        spawnIfMissing: false,
        clientInfo: { name: 'bridge-a', version: '1.0.0' },
      }),
      connectToDaemon({
        home: workspace,
        tier: 'ai',
        spawnIfMissing: false,
        clientInfo: { name: 'bridge-b', version: '1.0.0' },
      }),
    ]);

    try {
      const [resA, resB] = await Promise.all([
        clientA.request(Protocol.KERNEL_LIST, {}) as Promise<Protocol.KernelListResult>,
        clientB.request(Protocol.KERNEL_LIST, {}) as Promise<Protocol.KernelListResult>,
      ]);
      assert.ok(Array.isArray(resA.instances));
      assert.ok(Array.isArray(resB.instances));
    } finally {
      await Promise.all([clientA.close(), clientB.close()]);
    }
  });

  it('refuses a client with a different UID (mocked localPeerCredentials)', () => {
    const mockHost: Parameters<typeof verifyPeerCredentials>[2] = {
      localPeerCredentials: () => ({ pid: process.pid + 100, uid: 99999, gid: 99999 }),
      processStartTime: () => '0',
    };

    assert.throws(
      () => verifyPeerCredentials({} as Socket, { pid: process.pid, uid: 1000, startTime: '0' }, mockHost),
      (err: unknown) =>
        err instanceof PeerCredentialError
        && err.message.includes('peer uid 99999 does not match the daemon uid 1000'),
    );
  });

  it('refuses a Windows client with a different user SID', () => {
    assert.throws(
      () =>
        verifyWindowsPeer(
          { pid: process.pid + 100, user: 'S-1-5-21-999', birth: '12345' },
          { pid: process.pid, userSid: 'S-1-5-21-1000', startTime: 'win32:999' },
        ),
      (err: unknown) =>
        err instanceof PeerCredentialError
        && err.message.includes('peer user SID S-1-5-21-999 does not match the daemon user SID S-1-5-21-1000'),
    );
  });

  it('still refuses a same-user client with an invalid token', async () => {
    assert.ok(daemon !== undefined);
    const socket = await connectSocket(daemon.endpoint.socketPath);
    const badClient = new DaemonClient(socket, {
      psk: '0'.repeat(64),
      principal: 'ai',
      home: workspace,
      prologue: channelPrologue(daemon.endpoint.socketPath),
    });

    try {
      await assert.rejects(
        () =>
          badClient.connect({
            protocolVersion: Protocol.DAEMON_PROTOCOL_VERSION,
            clientInfo: { name: 'bad-token-client', version: '1.0.0' },
          }),
        (err: unknown) => err instanceof DaemonAuthError,
      );
    } finally {
      await badClient.close().catch(() => undefined);
    }
  });
});
