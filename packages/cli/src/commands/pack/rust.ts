import { execFile } from 'node:child_process';
import { copyFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { CommandError, describeError } from '../../core/errors.js';

const execFileAsync = promisify(execFile);

/**
 * Compiles a Rust guest crate (`Cargo.toml`) to `wasm32-unknown-unknown`
 * in release mode and copies the resulting `.wasm` to `wasmPath`.
 */
export async function compileRust(dir: string, entry: string, wasmPath: string): Promise<void> {
  const manifestPath = entry.endsWith('Cargo.toml') ? entry : join(dirname(entry), 'Cargo.toml');
  const crateDir = dirname(manifestPath);

  try {
    await execFileAsync(
      'cargo',
      ['build', '--manifest-path', manifestPath, '--target', 'wasm32-unknown-unknown', '--release'],
      { cwd: dir },
    );
  } catch (error: unknown) {
    throw new CommandError('PACK_RUST_BUILD_FAILED', `cargo build failed: ${describeError(error)}`);
  }

  const releaseDir = join(crateDir, 'target', 'wasm32-unknown-unknown', 'release');
  const entries = await readdir(releaseDir).catch(() => [] as string[]);
  const wasmFile = entries.find((f) => f.endsWith('.wasm'));
  if (!wasmFile) {
    throw new CommandError('PACK_RUST_NO_WASM', `No compiled .wasm found in ${releaseDir}`);
  }

  await copyFile(join(releaseDir, wasmFile), wasmPath);
}

/**
 * Compiles an official native Rust crate (`Cargo.toml`) in release mode,
 * copies the shared library as `native.node` into `outDir`, and writes a thin
 * `index.mjs` `defineParticipant(...)` bridge.
 */
export async function compileRustNative(dir: string, entry: string, outDir: string, id: string): Promise<void> {
  const { writeFile } = await import('node:fs/promises');
  const manifestPath = entry.endsWith('Cargo.toml') ? entry : join(dirname(entry), 'Cargo.toml');
  const crateDir = dirname(manifestPath);

  try {
    await execFileAsync('cargo', ['build', '--manifest-path', manifestPath, '--release'], { cwd: dir });
  } catch (error: unknown) {
    throw new CommandError('PACK_RUST_NATIVE_FAILED', `cargo build --release failed: ${describeError(error)}`);
  }

  const releaseDir = join(crateDir, 'target', 'release');
  const entries = await readdir(releaseDir).catch(() => [] as string[]);
  const libFile = entries.find((f) => f.endsWith('.node') || f.endsWith('.so') || f.endsWith('.dylib') || f.endsWith('.dll'));
  if (!libFile) {
    throw new CommandError('PACK_RUST_NO_NATIVE', `No compiled native library found in ${releaseDir}`);
  }

  await copyFile(join(releaseDir, libFile), join(outDir, 'native.node'));
  const wrapper = `import { createRequire } from 'node:module';
import { defineParticipant } from '@brud/sdk/participant';

const require = createRequire(import.meta.url);
const native = require('./native.node');

export const createService = defineParticipant({
  id: ${JSON.stringify(id)},
  description: 'Official native Rust participant',
  create: () => native,
  exposes: native.exposes ?? {},
});
`;
  await writeFile(join(outDir, 'index.mjs'), wrapper, 'utf8');
}
