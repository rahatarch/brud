#!/usr/bin/env node
// Packs @brud/mcp once, checks the tarball (including LICENSE), and writes SHA256SUMS and a manifest.
//   node scripts/release-mcp/pack.mjs [--out dir]
// Build first: npm run build:mcp
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT, parseArgs } from './lib/args.mjs';
import { failIfAny, run } from './lib/exec.mjs';
import { sha256Hex, sriSha512, verifySums, writeSums } from './lib/integrity.mjs';
import { MCP_NAME, checkTarballFiles, loadMcp } from './lib/mcp.mjs';

const args = parseArgs(process.argv.slice(2), ['ci', 'push', 'dry-run', 'sign']);
const out = resolve(args.out ?? join(ROOT, 'dist-release-mcp'));
const mcp = loadMcp(ROOT);
const version = mcp.json.version;
const file = `${MCP_NAME.replace('@', '').replace('/', '-')}-${version}.tgz`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

run('npm', ['pack', '--pack-destination', out], { cwd: join(ROOT, mcp.dir) });
const path = join(out, file);
const files = run('tar', ['-tzf', path]).stdout.split('\n').map((l) => l.trim()).filter(Boolean);
const problems = checkTarballFiles(files);
failIfAny('The tarball failed its checks:', problems);

const entry = {
  name: MCP_NAME,
  version,
  file,
  sha256: sha256Hex(path),
  integrity: sriSha512(path),
  size: statSync(path).size,
  fileCount: files.length,
};
console.log(`  packed ${file} (${(entry.size / 1024).toFixed(1)} kB, ${files.length} files, sha256: ${entry.sha256})`);
writeSums(out, [file]);
writeFileSync(join(out, 'release-manifest.json'), `${JSON.stringify({ version, packages: [entry] }, null, 2)}\n`);
failIfAny('SHA256SUMS does not verify:', verifySums(out));
console.log(`Packed ${MCP_NAME} ${version} into ${out}`);
