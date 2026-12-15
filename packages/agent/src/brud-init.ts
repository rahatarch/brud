import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

/** The languages `brud_init` scaffolds. Rust is deliberately out of scope. */
export type BrudInitLanguage = 'as' | 'js' | 'ts';

/** What a caller asks `brud_init` to create. */
export interface BrudInitInput {
  /** The project directory to initialize. Relative paths resolve against the agent process cwd. */
  readonly path: string;
  /** Scaffold a participant that owns a kind (`brud init --kind`). */
  readonly kind?: boolean;
  /** Scaffold a caged guest participant (`brud init --guest`). */
  readonly guest?: boolean;
  /** Guest language; only meaningful with `guest`. */
  readonly language?: BrudInitLanguage;
  /** Run `npm install`. Defaults to false so the tool never reaches the network by accident. */
  readonly install?: boolean;
  /** Fixed to npm. Any other value is refused. */
  readonly packageManager?: 'npm';
}

/** A structured error the tool returns instead of throwing. */
export interface BrudInitError {
  readonly code: string;
  readonly message: string;
}

/** The result of one `brud_init` call, safe to return as MCP structured content. */
export interface BrudInitResult {
  readonly ok: boolean;
  readonly alreadyInitialized: boolean;
  readonly projectPath: string;
  readonly name: string;
  readonly kind: boolean;
  readonly guest: boolean;
  readonly language: BrudInitLanguage | null;
  readonly packageManager: 'npm';
  readonly install: boolean;
  readonly configWritten: boolean;
  readonly needsFinish: boolean;
  readonly files: readonly string[];
  readonly phase: 'scaffolded' | 'installed';
  readonly stateDir: string;
  readonly createdAt: string;
  readonly error?: BrudInitError;
}

/** Options for tests and embedding: override how the CLI is located and run. */
export interface BrudInitOptions {
  /** Runs the CLI and returns its exit code and output. Defaults to spawning `brud`. */
  readonly run?: (args: readonly string[], cwd: string) => Promise<CliRun>;
  /** The current time, for deterministic manifests in tests. */
  readonly now?: () => Date;
}

/** What a CLI invocation produced. */
export interface CliRun {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/u;
const STATE_DIR = '.brudos';
const SCHEMA_VERSION = 1;

/** Trims leading and trailing hyphens in linear time, without regex backtracking on long runs. */
function trimHyphens(value: string): string {
  let start = 0;
  let end = value.length;

  while (start < end && value[start] === '-') {
    start += 1;
  }
  while (end > start && value[end - 1] === '-') {
    end -= 1;
  }

  return value.slice(start, end);
}

export function normalizeName(raw: string): string {
  return trimHyphens(raw.toLowerCase().replace(/[^a-z0-9-]+/gu, '-'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Parses the CLI's JSON result. `brud init --install` runs `npm install` with
 * inherited stdio, so npm's output lands on stdout before the JSON document;
 * find the last top-level `{` line and parse from there.
 */
function parseCliJson(text: string): unknown | undefined {
  const trimmed = text.trim();
  if (trimmed === '') {
    return undefined;
  }

  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    // Fall through to the trailing-object search.
  }

  const lines = text.split('\n');
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index]?.trim() !== '{') {
      continue;
    }
    try {
      return JSON.parse(lines.slice(index).join('\n').trim()) as unknown;
    } catch {
      // Keep looking for an earlier candidate.
    }
  }

  return undefined;
}

function errorResult(
  input: BrudInitInput,
  projectPath: string,
  name: string,
  createdAt: string,
  error: BrudInitError,
): BrudInitResult {
  return {
    ok: false,
    alreadyInitialized: false,
    projectPath,
    name,
    kind: input.kind === true,
    guest: input.guest === true,
    language: input.guest === true ? (input.language ?? 'as') : null,
    packageManager: 'npm',
    install: input.install === true,
    configWritten: false,
    needsFinish: false,
    files: [],
    phase: 'scaffolded',
    stateDir: join(projectPath, STATE_DIR),
    createdAt,
    error,
  };
}

/** Default runner: `BRUD_CLI_PATH` points at a cli.js (run it with this Node); otherwise spawn `brud`. */
function defaultRun(args: readonly string[], cwd: string): Promise<CliRun> {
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

/** Best-effort CLI version: read the manifest beside `BRUD_CLI_PATH`, else ask `brud --version`. */
async function detectCliVersion(run: (args: readonly string[], cwd: string) => Promise<CliRun>, cwd: string): Promise<string> {
  const explicit = process.env.BRUD_CLI_PATH;

  if (explicit !== undefined) {
    try {
      const manifest = JSON.parse(await readFile(join(dirname(explicit), '..', 'package.json'), 'utf8')) as { version?: unknown };
      if (typeof manifest.version === 'string') {
        return manifest.version;
      }
    } catch {
      // Fall through to the version probe.
    }
  }

  try {
    const probe = await run(['--version'], cwd);
    const text = probe.stdout.trim();
    return probe.code === 0 && /^\d+\.\d+\.\d+/u.test(text) ? text.split('\n')[0]! : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** The files that prove a directory is already a Brud project made for `name`. */
function projectMarkers(projectPath: string, name: string): { readonly packageJson: boolean; readonly participant: boolean; readonly config: boolean } {
  return {
    packageJson: existsSync(join(projectPath, 'package.json')),
    participant: existsSync(join(projectPath, 'src', 'participants', name, 'index.mjs')),
    config: existsSync(join(projectPath, 'brud.config.json')),
  };
}

/** True when a directory has entries other than the agent's own state directory. */
async function hasForeignEntries(projectPath: string): Promise<boolean> {
  const entries = (await readdir(projectPath)).filter((entry) => entry !== STATE_DIR);
  return entries.length > 0;
}

async function updateGitignore(projectPath: string): Promise<void> {
  const path = join(projectPath, '.gitignore');
  let current = '';

  try {
    current = await readFile(path, 'utf8');
  } catch {
    current = '';
  }

  const lines = current.split('\n');
  if (lines.some((line) => line.trim() === `${STATE_DIR}/` || line.trim() === STATE_DIR)) {
    return;
  }

  const prefix = current === '' || current.endsWith('\n') ? current : `${current}\n`;
  await writeFile(path, `${prefix}${STATE_DIR}/\n`, 'utf8');
}

interface StateDetails {
  readonly name: string;
  readonly kind: boolean;
  readonly guest: boolean;
  readonly language: BrudInitLanguage | null;
  readonly install: boolean;
  readonly configWritten: boolean;
  readonly needsFinish: boolean;
  readonly files: readonly string[];
  readonly alreadyInitialized: boolean;
  readonly createdAt: string;
  readonly cliVersion: string;
  readonly lastCommand: string;
}

async function ensureAgentState(projectPath: string, details: StateDetails): Promise<string> {
  const stateDir = join(projectPath, STATE_DIR);
  await mkdir(join(stateDir, 'logs'), { recursive: true });
  await mkdir(join(stateDir, 'cache'), { recursive: true });

  const manifestPath = join(stateDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    const manifest = {
      schemaVersion: SCHEMA_VERSION,
      name: details.name,
      projectPath,
      packageManager: 'npm',
      kind: details.kind,
      guest: details.guest,
      language: details.language,
      cliVersion: details.cliVersion,
      createdAt: details.createdAt,
    };
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  const state = {
    schemaVersion: SCHEMA_VERSION,
    phase: details.configWritten ? 'installed' : 'scaffolded',
    lastCommand: details.lastCommand,
    result: {
      ok: true,
      alreadyInitialized: details.alreadyInitialized,
      configWritten: details.configWritten,
      needsFinish: details.needsFinish,
      files: details.files,
    },
    updatedAt: new Date().toISOString(),
  };
  await writeFile(join(stateDir, 'state.json'), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  await updateGitignore(projectPath);

  return stateDir;
}

/**
 * Initializes a BrudOS project by wrapping `brud init` non-interactively,
 * then creates the agent-owned `.brudos/` state directory.
 *
 * The CLI is invoked with an explicit install decision (`--install` or
 * `--no-install`) and `--json`; the project root is passed as the child
 * process cwd so files never land in the agent process cwd.
 */
export async function runBrudInit(input: BrudInitInput, options: BrudInitOptions = {}): Promise<BrudInitResult> {
  const now = options.now ?? (() => new Date());
  const run = options.run ?? defaultRun;
  const createdAt = now().toISOString();

  if (input.packageManager !== undefined && input.packageManager !== 'npm') {
    return errorResult(input, '', '', createdAt, { code: 'UNSUPPORTED_PACKAGE_MANAGER', message: 'brud_init supports npm only' });
  }
  if (input.kind === true && input.guest === true) {
    return errorResult(input, '', '', createdAt, { code: 'MUTUALLY_EXCLUSIVE', message: 'kind and guest cannot both be true' });
  }
  if (input.language !== undefined && input.guest !== true) {
    return errorResult(input, '', '', createdAt, { code: 'LANGUAGE_REQUIRES_GUEST', message: 'language applies only to a guest project' });
  }

  const projectPath = resolve(input.path);
  const rawName = basename(projectPath);
  const name = normalizeName(rawName);

  if (!NAME_PATTERN.test(name)) {
    return errorResult(input, projectPath, name, createdAt, {
      code: 'INVALID_NAME',
      message: `"${rawName}" cannot be a participant name; use a folder whose name is lower-case letters, digits and hyphens, starting with a letter`,
    });
  }

  if (existsSync(projectPath)) {
    if (await hasForeignEntries(projectPath)) {
      const markers = projectMarkers(projectPath, name);

      if (markers.packageJson && markers.participant) {
        const cliVersion = await detectCliVersion(run, projectPath);
        const stateDir = await ensureAgentState(projectPath, {
          name,
          kind: input.kind === true,
          guest: input.guest === true,
          language: input.guest === true ? (input.language ?? 'as') : null,
          install: input.install === true,
          configWritten: markers.config,
          needsFinish: !markers.config,
          files: [],
          alreadyInitialized: true,
          createdAt,
          cliVersion,
          lastCommand: 'brud init (already initialized)',
        });

        return {
          ok: true,
          alreadyInitialized: true,
          projectPath,
          name,
          kind: input.kind === true,
          guest: input.guest === true,
          language: input.guest === true ? (input.language ?? 'as') : null,
          packageManager: 'npm',
          install: input.install === true,
          configWritten: markers.config,
          needsFinish: !markers.config,
          files: [],
          phase: markers.config ? 'installed' : 'scaffolded',
          stateDir,
          createdAt,
        };
      }

      return errorResult(input, projectPath, name, createdAt, {
        code: 'PROJECT_NOT_EMPTY',
        message: `${projectPath} is not empty and is not a Brud project made by brud init`,
      });
    }
  } else {
    await mkdir(projectPath, { recursive: true });
  }

  const args = [
    'init',
    ...(input.kind === true ? ['--kind'] : []),
    ...(input.guest === true ? ['--guest'] : []),
    ...(input.guest === true && input.language !== undefined ? ['--lang', input.language] : []),
    input.install === true ? '--install' : '--no-install',
    '--json',
  ];

  let cliRun: CliRun;
  try {
    cliRun = await run(args, projectPath);
  } catch (error: unknown) {
    return errorResult(input, projectPath, name, createdAt, {
      code: 'CLI_NOT_FOUND',
      message: `could not run the Brud CLI: ${error instanceof Error ? error.message : String(error)}. Put "brud" on PATH or set BRUD_CLI_PATH to its dist/cli.js.`,
    });
  }

  if (cliRun.code !== 0) {
    if (/INIT_EXISTS|refusing to overwrite/u.test(cliRun.stderr)) {
      return errorResult(input, projectPath, name, createdAt, {
        code: 'INIT_EXISTS',
        message: `${projectPath} already contains files brud init will not overwrite`,
      });
    }

    return errorResult(input, projectPath, name, createdAt, {
      code: 'INIT_FAILED',
      message: (cliRun.stderr.trim() || cliRun.stdout.trim() || `brud init exited with ${String(cliRun.code)}`).slice(0, 2000),
    });
  }

  const parsedValue = parseCliJson(cliRun.stdout);
  if (!isRecord(parsedValue)) {
    return errorResult(input, projectPath, name, createdAt, {
      code: 'INIT_OUTPUT_INVALID',
      message: 'brud init did not print the expected JSON result',
    });
  }
  const parsed = parsedValue;

  const resultName = typeof parsed.name === 'string' && parsed.name.length > 0 ? parsed.name : name;
  const files = Array.isArray(parsed.files) ? parsed.files.filter((file): file is string => typeof file === 'string') : [];
  const configWritten = parsed.configWritten === true;
  const cliVersion = await detectCliVersion(run, projectPath);
  const lastCommand = `brud ${args.filter((arg) => arg !== '--json').join(' ')}`.trim();

  const stateDir = await ensureAgentState(projectPath, {
    name: resultName,
    kind: input.kind === true,
    guest: input.guest === true,
    language: input.guest === true ? (input.language ?? 'as') : null,
    install: input.install === true,
    configWritten,
    needsFinish: !configWritten,
    files,
    alreadyInitialized: false,
    createdAt,
    cliVersion,
    lastCommand,
  });

  return {
    ok: true,
    alreadyInitialized: false,
    projectPath,
    name: resultName,
    kind: input.kind === true,
    guest: input.guest === true,
    language: input.guest === true ? (input.language ?? 'as') : null,
    packageManager: 'npm',
    install: input.install === true,
    configWritten,
    needsFinish: !configWritten,
    files,
    phase: configWritten ? 'installed' : 'scaffolded',
    stateDir,
    createdAt,
  };
}
