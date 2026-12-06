#!/usr/bin/env node
// Installs @brud/mcp (globally and into an empty project) and runs smoke checks.
//   node scripts/release-mcp/smoke.mjs --dir dist-release-mcp [--from-registry]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from './lib/args.mjs';
import { verifySums } from './lib/integrity.mjs';
import { MCP_NAME } from './lib/mcp.mjs';

const args = parseArgs(process.argv.slice(2));
const dir = resolve(args.dir ?? 'dist-release-mcp');
const { version, packages } = JSON.parse(readFileSync(join(dir, 'release-manifest.json'), 'utf8'));
const fromRegistry = Boolean(args['from-registry']);
const win = process.platform === 'win32';
const mcpSpec = fromRegistry ? `${MCP_NAME}@${version}` : join(dir, packages[0].file);

const results = [];
const tmpDirs = [];
const step = (name, fn) => {
  try {
    const detail = fn();
    results.push({ name, ok: true });
    console.log(`  [ok] ${name}${detail ? `: ${detail}` : ''}`);
  } catch (e) {
    results.push({ name, ok: false });
    console.error(`  [x] ${name}\n${String(e.message).split('\n').map((l) => `      ${l}`).join('\n')}`);
    finish();
  }
};
function finish() {
  for (const d of tmpDirs) { try { rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  const bad = results.filter((r) => !r.ok).length;
  console.log(bad === 0 ? `\nSmoke test passed (${results.length} checks).` : `\nSmoke test FAILED (${bad} of ${results.length}).`);
  process.exit(bad === 0 ? 0 : 1);
}

// Quote one argument for the platform shell, so a path containing a space stays one argument.
//
// POSIX: a single-quoted string is literal; the only character that can end it is `'`, written as
// `'\''` (close, escaped quote, reopen).
// Windows: cmd.exe hands the line to the program, which reads it with the C runtime rules — a double
// quote is written as `\"`, and a run of backslashes before a quote or at the end of the value is
// doubled, while backslashes anywhere else stay single.
function quotePosix(value) {
  let quoted = "'";

  for (const character of value) {
    quoted += character === "'" ? "'\\''" : character;
  }

  return `${quoted}'`;
}

function quoteWindows(value) {
  let quoted = '"';
  let backslashes = 0;

  for (const character of value) {
    if (character === '\\') {
      backslashes += 1;
      continue;
    }

    if (character === '"') {
      quoted += '\\'.repeat(backslashes * 2 + 1) + '"';
      backslashes = 0;
      continue;
    }

    quoted += '\\'.repeat(backslashes) + character;
    backslashes = 0;
  }

  return quoted + '\\'.repeat(backslashes * 2) + '"';
}

const q = (s) => {
  const value = String(s);

  return win ? quoteWindows(value) : quotePosix(value);
};
const npmBin = (tool) => join(dirname(process.execPath), 'node_modules', 'npm', 'bin', `${tool}-cli.js`);
function sh(parts, { cwd, env, check = true } = {}) {
  const direct = win && (parts[0] === 'npm' || parts[0] === 'npx') && existsSync(npmBin(parts[0]));
  const r = direct
    ? spawnSync(process.execPath, [npmBin(parts[0]), ...parts.slice(1)], { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    : spawnSync(parts.map(q).join(' '), { cwd, env: { ...process.env, ...env }, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  if (check && out.status !== 0) throw new Error(`${parts.join(' ')} exited ${out.status}\n${`${out.stdout}\n${out.stderr}`.trim().split('\n').slice(-15).join('\n')}`);
  return out;
}

const work = mkdtempSync(join(tmpdir(), 'brud mcp smoke ')); // space is deliberate
const home = join(work, 'home');
const scratch = win ? join(work, 'tmp') : mkdtempSync('/tmp/bms-');
tmpDirs.push(work, scratch);
mkdirSync(scratch, { recursive: true });
mkdirSync(home, { recursive: true });
const env = { HOME: home, USERPROFILE: home, TMPDIR: scratch, TEMP: scratch, TMP: scratch, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };

console.log(`MCP smoke test: ${fromRegistry ? 'registry' : 'tarball'} ${version} on ${process.platform}-${process.arch}, Node ${process.versions.node}`);

if (!fromRegistry) step('SHA256SUMS still matches the file', () => {
  const p = verifySums(dir);
  if (p.length) throw new Error(p.join('\n'));
});

// 1. Global install
const prefix = join(work, 'global prefix');
const brudMcp = win ? join(prefix, 'brud-mcp.cmd') : join(prefix, 'bin', 'brud-mcp');
step('npm install -g puts a working `brud-mcp` binary in place', () => {
  mkdirSync(prefix, { recursive: true });
  sh(['npm', 'install', '-g', '--prefix', prefix, mcpSpec], { cwd: work, env });
  if (!existsSync(brudMcp)) throw new Error(`the brud-mcp binary was not created at ${brudMcp}`);
});

step('globally installed `brud-mcp` starts without module errors', () => {
  const r = sh([brudMcp], { cwd: work, env, check: false });
  if (/ERR_MODULE_NOT_FOUND|Cannot find module|SyntaxError/.test(r.stderr)) {
    throw new Error(`brud-mcp failed to start:\n${r.stderr}`);
  }
});

// 2. Project install into an empty temp folder
const app = join(work, 'app');
step('install into an empty project', () => {
  mkdirSync(app, { recursive: true });
  sh(['npm', 'init', '-y'], { cwd: app, env });
  sh(['npm', 'install', mcpSpec], { cwd: app, env });
  const v = JSON.parse(readFileSync(join(app, 'node_modules', '@brud', 'mcp', 'package.json'), 'utf8')).version;
  if (v !== version) throw new Error(`installed @brud/mcp is ${v}, expected ${version}`);
});

step('import @brud/mcp exports cleanly from installed project', () => {
  sh([process.execPath, '-e', "import('@brud/mcp').then(m => { if (typeof m.createBrudMcpServer !== 'function' || typeof m.loadMcpConfig !== 'function') throw new Error('missing @brud/mcp exports'); })"], { cwd: app, env });
});

step('npx --no-install brud-mcp executes cleanly in project', () => {
  const r = sh(['npx', '--no-install', 'brud-mcp'], { cwd: app, env, check: false });
  if (/ERR_MODULE_NOT_FOUND|Cannot find module|SyntaxError/.test(r.stderr)) {
    throw new Error(`npx brud-mcp failed:\n${r.stderr}`);
  }
});

finish();
