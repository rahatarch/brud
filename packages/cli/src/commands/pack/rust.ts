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
