import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { packageExistsOnNpm, resolvePublishAuth, selectPublishAuth } from '../lib/auth.mjs';
import { buildBody, checkMcp, checkTarballFiles, checkVersionNotOnNpm, resolveCheckoutRef, shouldPublish, tagFor } from '../lib/mcp.mjs';
import { makeRepo } from './helpers.mjs';

const scriptsDir = join(dirname(fileURLToPath(import.meta.url)), '..');

test('tagFor uses the mcp-v prefix', () => {
  assert.equal(tagFor('0.0.1'), 'mcp-v0.0.1');
  assert.equal(/^v/.test(tagFor('0.0.1')), false);
});

test('checkMcp accepts a consistent tree and matching tag', () => {
  const { root } = makeRepo('0.0.1');
  assert.deepEqual(checkMcp(root, { version: '0.0.1', tag: 'mcp-v0.0.1' }), []);
});

test('tag mismatch fails checkMcp', () => {
  const { root } = makeRepo('0.0.1');
  const wrongPrefix = checkMcp(root, { version: '0.0.1', tag: 'v0.0.1' }).join('\n');
  assert.match(wrongPrefix, /tag v0\.0\.1 does not match version 0\.0\.1/);

  const wrongVersion = checkMcp(root, { version: '0.0.2', tag: 'mcp-v0.0.2' }).join('\n');
  assert.match(wrongVersion, /version is 0\.0\.1, expected 0\.0\.2/);
  assert.match(wrongVersion, /package-lock\.json packages\/mcp is 0\.0\.1, expected 0\.0\.2/);
});

test('version already on npm fails checkVersionNotOnNpm', () => {
  const found = checkVersionNotOnNpm('0.0.1', () => ({ status: 0, stdout: '0.0.1\n', stderr: '' }));
  assert.equal(found.length, 1);
  assert.match(found[0], /already exists on npm/);

  const missing = checkVersionNotOnNpm('0.0.1', () => ({ status: 1, stdout: '', stderr: 'npm error code E404' }));
  assert.deepEqual(missing, []);
});

test('missing LICENSE fails checkMcp, checkTarballFiles, and pack.mjs', () => {
  const { root, write } = makeRepo('0.0.1', {}, { includeLicense: false });
  assert.match(checkMcp(root, { version: '0.0.1', tag: 'mcp-v0.0.1' }).join('\n'), /LICENSE is missing/);

  const tarballProblems = checkTarballFiles([
    'package/package.json',
    'package/README.md',
    'package/dist/index.js',
    'package/dist/cli.js',
  ]);
  assert.match(tarballProblems.join('\n'), /LICENSE is missing from the tarball/);

  write('packages/mcp/dist/index.js', 'export {};\n');
  write('packages/mcp/dist/cli.js', '#!/usr/bin/env node\n');
  const packRun = spawnSync('node', [join(scriptsDir, 'pack.mjs'), '--out', join(root, 'out')], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, BRUD_MCP_RELEASE_ROOT: root },
    shell: process.platform === 'win32',
  });
  assert.notEqual(packRun.status, 0);
  assert.match(packRun.stderr, /LICENSE is missing from the tarball/);
  rmSync(root, { recursive: true, force: true });
});

test('auth selection: package exists selects OIDC and never reads NPM_TOKEN', () => {
  let tokenReadCount = 0;
  const auth = selectPublishAuth({
    pkgName: '@brud/mcp',
    runFn: () => ({ status: 0, stdout: '@brud/mcp\n', stderr: '' }),
    getToken: () => { tokenReadCount++; return 'should-not-be-read'; },
    inCi: true,
  });
  assert.equal(auth.mode, 'oidc');
  assert.equal(auth.useProvenance, true);
  assert.equal(auth.readToken, false);
  assert.equal('nodeAuthToken' in auth, false);
  assert.equal(tokenReadCount, 0);
});

test('auth selection: confirmed E404 selects bootstrap and reads NPM_TOKEN', () => {
  let tokenReadCount = 0;
  const auth = selectPublishAuth({
    pkgName: '@brud/mcp',
    runFn: () => ({ status: 1, stdout: '', stderr: 'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/@brud%2fmcp' }),
    getToken: () => { tokenReadCount++; return 'fake-bootstrap-token'; },
    inCi: true,
  });
  assert.equal(auth.mode, 'token');
  assert.equal(auth.useProvenance, false);
  assert.equal(auth.readToken, true);
  assert.equal(auth.nodeAuthToken, 'fake-bootstrap-token');
  assert.equal(tokenReadCount, 1);
});

test('auth selection: E404 with empty or missing NPM_TOKEN fails', () => {
  assert.throws(
    () => selectPublishAuth({
      pkgName: '@brud/mcp',
      runFn: () => ({ status: 1, stdout: '', stderr: 'npm error code E404' }),
      getToken: () => '   ',
      inCi: true,
    }),
    /NPM_TOKEN is missing or empty/,
  );
  assert.throws(
    () => resolvePublishAuth({ pkgName: '@brud/mcp', existsOnNpm: false, token: undefined, inCi: true }),
    /NPM_TOKEN is missing or empty/,
  );
});

test('auth selection: network error fails closed without reading NPM_TOKEN', () => {
  let tokenReadCount = 0;
  assert.throws(
    () => selectPublishAuth({
      pkgName: '@brud/mcp',
      runFn: () => ({ status: 1, stdout: '', stderr: 'npm error code ENOTFOUND\nnpm error network request failed' }),
      getToken: () => { tokenReadCount++; return 'secret'; },
      inCi: true,
    }),
    /without an explicit E404 code/,
  );
  assert.equal(tokenReadCount, 0);
});

test('auth selection: timeout fails closed without reading NPM_TOKEN', () => {
  let tokenReadCount = 0;
  assert.throws(
    () => selectPublishAuth({
      pkgName: '@brud/mcp',
      runFn: () => ({ status: 1, stdout: '', stderr: 'npm error code ETIMEDOUT\nnpm error network timeout' }),
      getToken: () => { tokenReadCount++; return 'secret'; },
      inCi: true,
    }),
    /without an explicit E404 code/,
  );
  assert.equal(tokenReadCount, 0);
});

test('auth selection: HTTP 5xx (even with loose 404 text) fails closed without reading NPM_TOKEN', () => {
  let tokenReadCount = 0;
  assert.throws(
    () => selectPublishAuth({
      pkgName: '@brud/mcp',
      runFn: () => ({ status: 1, stdout: '', stderr: 'npm error code E502\nnpm error 502 Bad Gateway (upstream 4040ms)' }),
      getToken: () => { tokenReadCount++; return 'secret'; },
      inCi: true,
    }),
    /without an explicit E404 code/,
  );
  assert.equal(tokenReadCount, 0);
});

test('auth selection: empty or unexpected output on exit 0 fails closed without reading NPM_TOKEN', () => {
  for (const stdout of ['', '   \n', '@brud/other']) {
    let tokenReadCount = 0;
    assert.throws(
      () => selectPublishAuth({
        pkgName: '@brud/mcp',
        runFn: () => ({ status: 0, stdout, stderr: '' }),
        getToken: () => { tokenReadCount++; return 'secret'; },
        inCi: true,
      }),
      /Unexpected response from npm/,
    );
    assert.equal(tokenReadCount, 0);
  }
  assert.equal(packageExistsOnNpm('@brud/mcp', () => ({ status: 0, stdout: '@brud/mcp\n', stderr: '' })), true);
});

test('buildBody includes Packages and Verification sections', () => {
  const body = buildBody({
    notes: null,
    pkg: { name: '@brud/mcp', version: '0.0.1', integrity: 'sha512-abcdefghijklmnopqrstuvwxyz' },
    nodeRange: '>=22',
    commit: 'abc123',
    tag: 'mcp-v0.0.1',
    repo: 'o/r',
  });
  assert.match(body, /## Packages/);
  assert.match(body, /npm install @brud\/mcp@0\.0\.1/);
  assert.match(body, /## Verification/);
});

function parseWorkflowJobs(workflowText) {
  const jobsSection = workflowText.split(/\r?\njobs:\r?\n/)[1] ?? '';
  const jobs = {};
  let current = null;
  let blockLines = [];
  const flush = () => {
    if (!current) return;
    const block = blockLines.join('\n');
    const ifMatch = /^\s{4}if:\s*(.+)$/m.exec(block);
    const needsMatch = /^\s{4}needs:\s*(.+)$/m.exec(block);
    const rawNeeds = needsMatch ? needsMatch[1].trim() : '';
    const needs = rawNeeds.startsWith('[')
      ? rawNeeds.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean)
      : (rawNeeds ? [rawNeeds] : []);
    jobs[current] = { ifLine: ifMatch ? ifMatch[1].trim() : null, needs, block };
  };
  for (const line of jobsSection.split(/\r?\n/)) {
    const m = /^  ([a-z0-9-]+):\s*$/.exec(line);
    if (m) {
      flush();
      current = m[1];
      blockLines = [];
    } else if (current) {
      blockLines.push(line);
    }
  }
  flush();
  return jobs;
}

function hasPublishInChain(jobs, jobId, seen = new Set()) {
  if (seen.has(jobId)) return false;
  seen.add(jobId);
  for (const dep of jobs[jobId]?.needs ?? []) {
    if (dep === 'publish' || hasPublishInChain(jobs, dep, seen)) return true;
  }
  return false;
}

test('dry-run switch skips publish when dry_run is true and publishes on tag push or dry_run false', () => {
  assert.equal(shouldPublish({ eventName: 'push' }), true);
  assert.equal(shouldPublish({ eventName: 'workflow_dispatch', dryRun: true }), false);
  assert.equal(shouldPublish({ eventName: 'workflow_dispatch' }), false);
  assert.equal(shouldPublish({ eventName: 'workflow_dispatch', dryRun: false }), true);

  const workflowPath = process.env.BRUD_MCP_WORKFLOW_PATH
    ?? join(scriptsDir, '..', '..', '.github', 'workflows', 'release-mcp.yml');
  const workflow = readFileSync(workflowPath, 'utf8');

  const dryRunBlock = /dry_run:\r?\n((?:\s{8}.*\r?\n)*)/.exec(workflow)?.[1] ?? '';
  assert.match(dryRunBlock, /type:\s*boolean/);
  assert.match(dryRunBlock, /default:\s*true/);

  const jobs = parseWorkflowJobs(workflow);
  assert.ok(jobs.publish, 'publish job must exist');
  assert.equal(jobs.publish.ifLine, "github.event_name == 'push' || inputs.dry_run == false");

  const releasingJobs = Object.entries(jobs)
    .filter(([, j]) => /publish\.mjs|npm publish|gh release create/.test(j.block))
    .map(([id]) => id);
  assert.ok(releasingJobs.includes('publish'));
  assert.ok(releasingJobs.includes('github-release'));
  for (const id of releasingJobs) {
    if (id !== 'publish') {
      assert.equal(hasPublishInChain(jobs, id), true, `${id} must depend on publish`);
    }
  }
  assert.equal(hasPublishInChain(jobs, 'registry-check'), true);
});

test('resolveCheckoutRef handles tag push, dry run without tag, real publish without tag, and manual run with tag', () => {
  assert.equal(
    resolveCheckoutRef({ eventName: 'push', ref: 'refs/tags/mcp-v0.0.1', sha: 'deadbeef' }),
    'refs/tags/mcp-v0.0.1',
  );
  assert.equal(
    resolveCheckoutRef({ eventName: 'workflow_dispatch', sha: 'deadbeef', tag: '', dryRun: true }),
    'deadbeef',
  );
  assert.throws(
    () => resolveCheckoutRef({ eventName: 'workflow_dispatch', sha: 'deadbeef', tag: '', dryRun: false }),
    /A real publish needs a tag\./,
  );
  assert.equal(
    resolveCheckoutRef({ eventName: 'workflow_dispatch', sha: 'deadbeef', tag: 'mcp-v0.0.1', dryRun: true }),
    'refs/tags/mcp-v0.0.1',
  );
  assert.equal(
    resolveCheckoutRef({ eventName: 'workflow_dispatch', sha: 'deadbeef', tag: 'mcp-v0.0.1', dryRun: false }),
    'refs/tags/mcp-v0.0.1',
  );

  const workflowPath = process.env.BRUD_MCP_WORKFLOW_PATH
    ?? join(scriptsDir, '..', '..', '.github', 'workflows', 'release-mcp.yml');
  const workflow = readFileSync(workflowPath, 'utf8');

  const tagBlock = /tag:\r?\n((?:\s{8}.*\r?\n)*)/.exec(workflow)?.[1] ?? '';
  assert.match(tagBlock, /required:\s*false/);
  assert.match(workflow, /CHECKOUT_REF:.*github\.sha/);

  const jobs = parseWorkflowJobs(workflow);
  assert.ok(jobs.verify, 'verify job must exist');
  assert.match(jobs.verify.block, /workflow_dispatch/);
  assert.match(jobs.verify.block, /inputs\.dry_run.*false/);
  assert.match(jobs.verify.block, /-z "\$TAG"/);
  assert.match(jobs.verify.block, /A real publish needs a tag\./);
});
