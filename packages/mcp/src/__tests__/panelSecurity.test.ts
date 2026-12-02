import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApprovalQueue, McpLogger, acquireSharedPanel } from '../index.js';

function rawHttpGet(url: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = httpRequest(
      {
        hostname: parsed.hostname,
        port: Number(parsed.port),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('ApprovalQueue expiry & fail-closed behavior', () => {
  it('expires pending approvals after 120s using fake timers', () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    try {
      const queue = new ApprovalQueue();
      const created = queue.createPending({
        client: 'Cursor',
        tool: 'invoice_void',
        kind: 'invoice',
        operation: 'void',
        args: { id: 7 },
        timeoutMs: 120_000,
      });

      assert.equal(queue.getStatus(created.approvalId), 'pending');
      mock.timers.tick(120_001);
      assert.equal(queue.getStatus(created.approvalId), 'expired');
    } finally {
      mock.timers.reset();
    }
  });

  it('fails closed on leader exit and denies both leader and follower pending approvals', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-leader-'));
    const logs: string[] = [];
    try {
      const leader = await acquireSharedPanel({ home, logger: new McpLogger((l) => logs.push(l)) });
      assert.equal(leader.isLeader, true);

      const follower = await acquireSharedPanel({ home, logger: new McpLogger((l) => logs.push(l)) });
      assert.equal(follower.isLeader, false);

      const leaderPending = await leader.createApproval({
        client: 'Claude',
        tool: 'invoice_create',
        kind: 'invoice',
        operation: 'create',
        args: { id: 10 },
        timeoutMs: 120_000,
      });

      const followerPending = await follower.createApproval({
        client: 'Cursor',
        tool: 'invoice_void',
        kind: 'invoice',
        operation: 'void',
        args: { id: 1 },
        timeoutMs: 120_000,
      });

      await leader.close();
      assert.equal(await leader.getApprovalStatus(leaderPending.approvalId), 'denied');
      assert.equal(await follower.getApprovalStatus(followerPending.approvalId), 'denied');
      assert.ok(logs.some((line) => line.includes('leader exited before approval')));
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('elects exactly one leader under concurrent lock acquisition', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-race-'));
    try {
      const handles = await Promise.all(
        Array.from({ length: 5 }, () => acquireSharedPanel({ home, logger: new McpLogger(() => {}) })),
      );
      const leaders = handles.filter((h) => h.isLeader);
      const followers = handles.filter((h) => !h.isLeader);
      assert.equal(leaders.length, 1);
      assert.equal(followers.length, 4);
      await Promise.all(handles.map((h) => h.close()));
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('recovers from a stale PID lock file', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-stale-'));
    try {
      writeFileSync(join(home, 'mcp-panel.lock'), JSON.stringify({ pid: 999999 }));
      const leader = await acquireSharedPanel({ home, logger: new McpLogger(() => {}) });
      assert.equal(leader.isLeader, true);
      await leader.close();
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('Control panel security (token, Host, Origin, GET-rejection, single-use link)', () => {
  it('enforces 401/403/405 and single-use approval link -> HttpOnly cookie -> POST approve', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-mcp-sec-'));
    const leader = await acquireSharedPanel({ home, logger: new McpLogger(() => {}) });
    try {
      const created = await leader.createApproval({
        client: 'Claude',
        tool: 'order_refund',
        kind: 'order',
        operation: 'refund',
        args: { id: 7 },
        timeoutMs: 120_000,
      });

      // 1. Missing bearer token -> 401
      const unauth = await fetch(`${leader.baseUrl}/api/state`);
      assert.equal(unauth.status, 401);

      // 2. Wrong Origin -> 403
      const badOrigin = await fetch(`${leader.baseUrl}/api/approvals/${created.approvalId}/approve`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${leader.bearerToken}`,
          origin: 'https://evil.example',
        },
      });
      assert.equal(badOrigin.status, 403);

      // 3. DNS-rebinding Host header -> 403
      const dnsRebind = await rawHttpGet(`${leader.baseUrl}/api/state`, {
        host: 'evil.attacker.com',
        authorization: `Bearer ${leader.bearerToken}`,
      });
      assert.equal(dnsRebind.status, 403);

      // 4. GET on approve endpoint -> 405
      const getApprove = await fetch(`${leader.baseUrl}/api/approvals/${created.approvalId}/approve`, {
        method: 'GET',
        headers: { authorization: `Bearer ${leader.bearerToken}` },
      });
      assert.equal(getApprove.status, 405);

      // 5. Browser single-use approval URL -> sets HttpOnly SameSite=Strict cookie; second use fails (401)
      const linkRes = await fetch(created.approvalUrl);
      assert.equal(linkRes.status, 200);
      const setCookie = linkRes.headers.get('set-cookie') ?? '';
      assert.ok(setCookie.includes('HttpOnly'));
      assert.ok(setCookie.includes('SameSite=Strict'));

      const replayLink = await fetch(created.approvalUrl);
      assert.equal(replayLink.status, 401);

      // 6. POST approve with session cookie + panel's own Origin succeeds
      const cookiePair = setCookie.split(';')[0] ?? '';
      const approveRes = await fetch(`${leader.baseUrl}/api/approvals/${created.approvalId}/approve`, {
        method: 'POST',
        headers: {
          cookie: cookiePair,
          origin: leader.baseUrl,
        },
      });
      assert.equal(approveRes.status, 200);
      assert.equal(await leader.getApprovalStatus(created.approvalId), 'approved');
    } finally {
      await leader.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});
