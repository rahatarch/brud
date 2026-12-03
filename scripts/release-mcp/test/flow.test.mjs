// End-to-end test of the local @brud/mcp release steps against a throwaway git repo.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeRepo } from './helpers.mjs';

const scripts = join(dirname(fileURLToPath(import.meta.url)), '..');
const sh = (cmd, args, cwd, env = {}) =>
  spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, shell: process.platform === 'win32' && cmd === 'npm' });
const git = (cwd, ...args) => {
  const r = sh('git', args, cwd);
  assert.equal(r.status, 0, `git ${args.join(' ')}\n${r.stderr}`);
  return r.stdout.trim();
};
const script = (name, cwd, args) =>
  sh('node', [join(scripts, name), ...args], cwd, { BRUD_MCP_RELEASE_ROOT: cwd, npm_config_audit: 'false', npm_config_fund: 'false' });

function setup() {
  const { root, write } = makeRepo('0.0.1');
  const remote = mkdtempSync(join(tmpdir(), 'brud-mcp-remote-'));
  mkdirSync(remote, { recursive: true });
  git(remote, 'init', '--bare', '-b', 'main');
  const lock = sh('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], root);
  assert.equal(lock.status, 0, lock.stderr);
  git(root, 'init', '-b', 'main');
  git(root, 'config', 'user.email', 't@example.test');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'initial');
  git(root, 'remote', 'add', 'origin', remote);
  git(root, 'push', '-u', 'origin', 'main');
  git(root, 'checkout', '-b', 'release/0.0.2');
  return { root, remote, write };
}

test('prepare then tag: bumps @brud/mcp on release branch, commits only named files, creates annotated mcp-v tag, pushes it', () => {
  const { root, remote } = setup();
  try {
    const dry = script('prepare.mjs', root, ['0.0.2', '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(git(root, 'status', '--porcelain'), '');

    const prep = script('prepare.mjs', root, ['0.0.2']);
    assert.equal(prep.status, 0, `${prep.stdout}\n${prep.stderr}`);
    assert.equal(git(root, 'log', '-1', '--format=%s'), 'release(mcp): mcp-v0.0.2');
    const committed = git(root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n').sort();
    assert.deepEqual(committed, ['package-lock.json', 'packages/mcp/package.json']);
    const manifest = JSON.parse(readFileSync(join(root, 'packages/mcp/package.json'), 'utf8'));
    assert.equal(manifest.version, '0.0.2');
    assert.equal(JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages['packages/mcp'].version, '0.0.2');

    git(root, 'checkout', 'main');
    git(root, 'merge', '--ff-only', 'release/0.0.2');
    const early = script('tag.mjs', root, ['0.0.2']);
    assert.notEqual(early.status, 0);
    assert.match(early.stderr, /origin\/main/);

    git(root, 'push', 'origin', 'main');
    const tagged = script('tag.mjs', root, ['0.0.2', '--push']);
    assert.equal(tagged.status, 0, `${tagged.stdout}\n${tagged.stderr}`);
    assert.equal(git(root, 'cat-file', '-t', 'refs/tags/mcp-v0.0.2'), 'tag');
    assert.equal(git(remote, 'tag', '--list', 'mcp-v0.0.2'), 'mcp-v0.0.2');
    assert.equal(git(remote, 'tag', '--list', 'v*'), '');

    const again = script('tag.mjs', root, ['0.0.2']);
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /already exists/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(remote, { recursive: true, force: true });
  }
});

test('prepare refuses on main and leaves untracked files uncommitted', () => {
  const { root, remote, write } = setup();
  try {
    git(root, 'checkout', 'main');
    const onMain = script('prepare.mjs', root, ['0.0.2']);
    assert.notEqual(onMain.status, 0);
    assert.match(onMain.stderr, /Refusing to prepare a release on main/);
    assert.equal(git(root, 'log', '-1', '--format=%s'), 'initial');

    git(root, 'checkout', 'release/0.0.2');
    write('BrudOS MCP Blueprint & Magic Onboarding Plan.md', 'untracked\n');
    const withUntracked = script('prepare.mjs', root, ['0.0.2']);
    assert.notEqual(withUntracked.status, 0);
    assert.match(withUntracked.stderr, /uncommitted changes/);
    assert.equal(git(root, 'ls-files', 'BrudOS MCP Blueprint & Magic Onboarding Plan.md'), '');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(remote, { recursive: true, force: true });
  }
});
