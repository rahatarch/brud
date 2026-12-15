import { spawn } from 'node:child_process';

/** What one Brud CLI invocation produced. */
export interface BrudCliRun {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `brud <args>` in `cwd`. Injected by tests. */
export type BrudCliRunner = (args: readonly string[], cwd: string) => Promise<BrudCliRun>;

/**
 * Default runner: `BRUD_CLI_PATH` points at a cli.js (run it with this Node);
 * otherwise spawn `brud`. Matches the pattern used by `brud_init`.
 */
export function runBrudCli(args: readonly string[], cwd: string): Promise<BrudCliRun> {
  const explicit = process.env.BRUD_CLI_PATH;
  const command = explicit === undefined ? 'brud' : process.execPath;
  const argv = explicit === undefined ? [...args] : [explicit, ...args];

  return new Promise((done, fail) => {
    const child = spawn(command, argv, {
      cwd,
      shell: process.platform === 'win32' && explicit === undefined,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    child.once('error', fail);
    child.once('close', (code) => { done({ code, stdout, stderr }); });
  });
}
