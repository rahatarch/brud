import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpLogger, acquireSharedPanel } from '../index.js';

describe('Read-only activity log panel security & leader election', () => {
  it('enforces 401/403 on Host, Origin, and bearer token, and records read-only logs', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-panel-sec-'));
    const logger = new McpLogger(() => {});
    const panel = await acquireSharedPanel({ home, logger });

    try {
      // Missing bearer token -> 401
      const unauth = await fetch(`${panel.baseUrl}/api/state`);
      assert.equal(unauth.status, 401);

      // Wrong bearer token -> 401
      const wrongAuth = await fetch(`${panel.baseUrl}/api/state`, {
        headers: { authorization: 'Bearer wrong-token' },
      });
      assert.equal(wrongAuth.status, 401);

      // Foreign Origin -> 403
      const badOrigin = await fetch(`${panel.baseUrl}/api/state`, {
        headers: {
          authorization: `Bearer ${panel.bearerToken}`,
          origin: 'https://evil.example',
        },
      });
      assert.equal(badOrigin.status, 403);

      // Approval routes no longer exist in v1 (404)
      const oldApprove = await fetch(`${panel.baseUrl}/api/approvals/abc/approve`, {
        method: 'POST',
        headers: { authorization: `Bearer ${panel.bearerToken}` },
      });
      assert.equal(oldApprove.status, 404);

      // Valid log write & read
      await panel.recordLog({ client: 'ClaudeDesktop', tool: 'ledger_summary', decision: 'allow' });
      const stateRes = await fetch(`${panel.baseUrl}/api/state`, {
        headers: { authorization: `Bearer ${panel.bearerToken}` },
      });
      assert.equal(stateRes.status, 200);
      const state = await stateRes.json() as { logs: Array<{ client: string; tool: string; decision: string }> };
      assert.equal(state.logs.length, 1);
      assert.equal(state.logs[0]?.tool, 'ledger_summary');
    } finally {
      await panel.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('elects exactly one leader under concurrent lock acquisition and recovers from a stale PID lock', async () => {
    const home = mkdtempSync(join(tmpdir(), 'brud-panel-lock-'));
    const logger = new McpLogger(() => {});

    // 1. Stale PID lock recovery
    writeFileSync(join(home, 'mcp-panel.lock'), JSON.stringify({ pid: 999_999_999 }), { mode: 0o600 });
    const recovered = await acquireSharedPanel({ home, logger });
    assert.equal(recovered.isLeader, true);
    const lock = JSON.parse(readFileSync(join(home, 'mcp-panel.lock'), 'utf8')) as { pid: number };
    assert.equal(lock.pid, process.pid);
    await recovered.close();

    // 2. Concurrent election: 1 leader, 4 followers
    const handles = await Promise.all(
      Array.from({ length: 5 }, () => acquireSharedPanel({ home, logger })),
    );
    try {
      const leaders = handles.filter((h) => h.isLeader);
      assert.equal(leaders.length, 1);
      const urls = new Set(handles.map((h) => h.baseUrl));
      assert.equal(urls.size, 1);
    } finally {
      await Promise.all(handles.map((h) => h.close()));
      rmSync(home, { recursive: true, force: true });
    }
  });
});
