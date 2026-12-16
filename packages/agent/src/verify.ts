import { join, resolve } from 'node:path';
import { runBrudCli, type BrudCliRunner } from './brud-cli.js';
import { resolveInspectTarget } from './inspect.js';
import type { AgentError } from './understand.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cliNotFound(error: unknown): AgentError {
  return {
    code: 'CLI_NOT_FOUND',
    message: `could not run the Brud CLI: ${error instanceof Error ? error.message : String(error)}. Put "brud" on PATH or set BRUD_CLI_PATH to its dist/cli.js.`,
  };
}

/** One line of a CLI checklist finding. */
export interface CliFinding {
  readonly id: string;
  readonly title: string;
  readonly status: 'pass' | 'fail' | 'warn' | 'info';
  readonly cause?: string;
  readonly fix?: string;
}

/** What `brud check` and `brud doctor` return. */
export interface FindingsResult {
  readonly ok: boolean;
  readonly target: string;
  readonly configPath: string;
  readonly findings: readonly CliFinding[];
  readonly cliExitCode?: number | null;
  readonly error?: AgentError;
}

/** What `brud_check` accepts. */
export interface CheckInput {
  /** The project directory, or the composition file itself. */
  readonly path: string;
  /** Composition options, each a `key=value` pair mirroring `--option`. */
  readonly options?: readonly string[];
}

/** What `brud_check` returns. */
export type CheckResult = FindingsResult;

/** Options for tests and embedding. */
export interface CheckOptions {
  readonly run?: BrudCliRunner;
}

/** What `brud_doctor` accepts. */
export interface DoctorInput extends CheckInput {
  /** Daemon home directory, mirroring `--home`. */
  readonly home?: string;
}

/** What `brud_doctor` returns. */
export type DoctorResult = FindingsResult;

/** Options for tests and embedding. */
export interface DoctorOptions {
  readonly run?: BrudCliRunner;
}

function asFinding(value: unknown): CliFinding | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string') {
    return null;
  }
  if (value.status !== 'pass' && value.status !== 'fail' && value.status !== 'warn' && value.status !== 'info') {
    return null;
  }

  return {
    id: value.id,
    title: value.title,
    status: value.status,
    ...(typeof value.cause === 'string' ? { cause: value.cause } : {}),
    ...(typeof value.fix === 'string' ? { fix: value.fix } : {}),
  };
}

function parseFindings(value: unknown): CliFinding[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const findings: CliFinding[] = [];
  for (const entry of value) {
    const finding = asFinding(entry);
    if (finding === null) {
      return null;
    }
    findings.push(finding);
  }

  return findings;
}

function failureMessage(stderr: string, stdout: string, fallback: string): string {
  return (stderr.trim() || stdout.trim() || fallback).slice(0, 2000);
}

async function runFindingsTool(
  command: 'check' | 'doctor',
  input: DoctorInput,
  runner: BrudCliRunner,
): Promise<FindingsResult> {
  const { projectDir, configPath } = resolveInspectTarget(input.path);
  const args = [command, configPath, '--json'];

  if (input.home !== undefined) {
    args.push('--home', input.home);
  }
  for (const option of input.options ?? []) {
    args.push('--option', option);
  }

  const failedCode = command === 'check' ? 'CHECK_FAILED' : 'DOCTOR_FAILED';
  const invalidCode = command === 'check' ? 'CHECK_OUTPUT_INVALID' : 'DOCTOR_OUTPUT_INVALID';

  let cli;
  try {
    cli = await runner(args, projectDir);
  } catch (error: unknown) {
    return { ok: false, target: projectDir, configPath, findings: [], error: cliNotFound(error) };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cli.stdout);
  } catch {
    parsed = undefined;
  }

  const findings = isRecord(parsed) ? parseFindings(parsed.findings) : null;

  if (isRecord(parsed) && typeof parsed.ok === 'boolean' && findings !== null) {
    return {
      ok: parsed.ok && cli.code === 0,
      target: projectDir,
      configPath,
      findings,
      cliExitCode: cli.code,
    };
  }

  if (cli.code !== 0) {
    return {
      ok: false,
      target: projectDir,
      configPath,
      findings: [],
      cliExitCode: cli.code,
      error: {
        code: failedCode,
        message: failureMessage(cli.stderr, cli.stdout, `brud ${command} exited with ${String(cli.code)}`),
      },
    };
  }

  return {
    ok: false,
    target: projectDir,
    configPath,
    findings: [],
    cliExitCode: cli.code,
    error: {
      code: invalidCode,
      message: `brud ${command} did not print the expected JSON (findings array)`,
    },
  };
}

/**
 * Runs `brud check <config> --json` (read-only): the CLI boots the composition
 * in a scratch kernel and reports its findings. The agent never boots anything.
 */
export async function runBrudCheck(input: CheckInput, options: CheckOptions = {}): Promise<CheckResult> {
  return runFindingsTool('check', input, options.run ?? runBrudCli);
}

/** Runs `brud doctor <config> --json` (read-only) and returns the health findings. */
export async function runBrudDoctor(input: DoctorInput, options: DoctorOptions = {}): Promise<DoctorResult> {
  return runFindingsTool('doctor', input, options.run ?? runBrudCli);
}

/** What `brud_verify` accepts. */
export interface VerifyInput extends DoctorInput {}

/** One check bundled in the verify report. */
export type VerifyCheck = FindingsResult;

/** One failing item in the verify report, naming the check it came from. */
export interface VerifyFailure {
  readonly source: 'check' | 'doctor';
  readonly id: string;
  readonly title: string;
  readonly cause?: string;
  readonly fix?: string;
  readonly error?: AgentError;
}

/** What `brud_verify` returns: both checklists plus one overall verdict. */
export interface VerifyResult {
  readonly ok: boolean;
  readonly target: string;
  readonly configPath: string;
  readonly verdict: 'pass' | 'fail';
  readonly checks: {
    readonly check: CheckResult;
    readonly doctor: DoctorResult;
  };
  readonly failures: readonly VerifyFailure[];
}

/** Options for tests and embedding. */
export interface VerifyOptions {
  readonly run?: BrudCliRunner;
}

function failuresFor(source: 'check' | 'doctor', result: FindingsResult): VerifyFailure[] {
  const failures: VerifyFailure[] = [];

  for (const finding of result.findings) {
    if (finding.status === 'fail') {
      failures.push({
        source,
        id: finding.id,
        title: finding.title,
        ...(finding.cause === undefined ? {} : { cause: finding.cause }),
        ...(finding.fix === undefined ? {} : { fix: finding.fix }),
      });
    }
  }

  if (!result.ok && failures.length === 0) {
    failures.push(
      result.error === undefined
        ? { source, id: `${source}.failed`, title: `brud ${source} did not pass` }
        : { source, id: result.error.code, title: `brud ${source} failed`, cause: result.error.message, error: result.error },
    );
  }

  return failures;
}

/**
 * Runs both `brud check` and `brud doctor` for one target and aggregates their
 * checklists into a single pass/fail verdict. Read-only: the CLI writes only
 * its scratch folders.
 */
export async function runBrudVerify(input: VerifyInput, options: VerifyOptions = {}): Promise<VerifyResult> {
  const checkInput: CheckInput = {
    path: input.path,
    ...(input.options === undefined ? {} : { options: input.options }),
  };
  const check = await runBrudCheck(checkInput, options);
  const doctor = await runBrudDoctor(input, options);
  const failures = [...failuresFor('check', check), ...failuresFor('doctor', doctor)];
  const ok = check.ok && doctor.ok && failures.length === 0;

  return {
    ok,
    target: check.target,
    configPath: check.configPath,
    verdict: ok ? 'pass' : 'fail',
    checks: { check, doctor },
    failures,
  };
}

/** What `brud_call` accepts. */
export interface CallInput {
  /** The project directory to run in (the CLI's cwd). */
  readonly path: string;
  /** Brud document text to route. Provide `text` or `file`. */
  readonly text?: string;
  /** Path to a Brud document file, mirroring `--file`. Provide `text` or `file`. */
  readonly file?: string;
  /** Composition path, mirroring `--config`. */
  readonly config?: string;
  /** Kernel state directory, mirroring `--state`. */
  readonly state?: string;
  /** Route through the daemon, mirroring `--daemon`. */
  readonly daemon?: boolean;
  /** Daemon tier, mirroring `--tier`. */
  readonly tier?: 'ui' | 'ai';
  /** Daemon home directory, mirroring `--home`. */
  readonly home?: string;
  /** Host capabilities, each mirroring one `--cap`. */
  readonly capabilities?: readonly string[];
  /** Composition options, each a `key=value` pair mirroring `--option`. */
  readonly options?: readonly string[];
}

/** What `brud_call` returns: the CLI's route result plus exit metadata. */
export interface CallResult {
  readonly ok: boolean;
  readonly target: string;
  readonly configPath: string;
  readonly status?: string;
  readonly operations?: readonly unknown[];
  readonly dispatched?: number;
  readonly failed?: number;
  readonly parseError?: unknown;
  readonly cliExitCode?: number | null;
  readonly error?: AgentError;
}

/** Options for tests and embedding. */
export interface CallOptions {
  readonly run?: BrudCliRunner;
}

interface RouteFields {
  readonly status: string;
  readonly operations: readonly unknown[];
  readonly dispatched?: number;
  readonly failed?: number;
  readonly parseError?: unknown;
}

function routeFields(parsed: unknown): RouteFields | null {
  if (!isRecord(parsed) || typeof parsed.status !== 'string' || !Array.isArray(parsed.operations)) {
    return null;
  }

  return {
    status: parsed.status,
    operations: parsed.operations,
    ...(typeof parsed.dispatched === 'number' ? { dispatched: parsed.dispatched } : {}),
    ...(typeof parsed.failed === 'number' ? { failed: parsed.failed } : {}),
    ...(parsed.parseError !== undefined ? { parseError: parsed.parseError } : {}),
  };
}

/**
 * Runs `brud call <text|-> --json` (one Brud document) and returns the CLI's
 * route result. A route that does not succeed exits 1; its JSON is still
 * returned with `ok: false`.
 */
export async function runBrudCall(input: CallInput, options: CallOptions = {}): Promise<CallResult> {
  const run = options.run ?? runBrudCli;
  const target = resolve(input.path);
  const configPath = input.config === undefined ? join(target, 'brud.config.json') : resolve(target, input.config);

  const hasText = input.text !== undefined && input.text.length > 0;
  const hasFile = input.file !== undefined && input.file.length > 0;

  if (!hasText && !hasFile) {
    return {
      ok: false,
      target,
      configPath,
      error: { code: 'CALL_TEXT_REQUIRED', message: 'Provide the Brud document text or a document file.' },
    };
  }

  const args = ['call'];
  if (!hasFile) {
    args.push(input.text as string);
  }
  args.push('--json');

  if (input.config !== undefined) {
    args.push('--config', input.config);
  }
  if (input.state !== undefined) {
    args.push('--state', input.state);
  }
  if (input.daemon === true) {
    args.push('--daemon');
  }
  if (input.tier !== undefined) {
    args.push('--tier', input.tier);
  }
  if (input.home !== undefined) {
    args.push('--home', input.home);
  }
  if (hasFile) {
    args.push('--file', input.file as string);
  }
  for (const capability of input.capabilities ?? []) {
    args.push('--cap', capability);
  }
  for (const option of input.options ?? []) {
    args.push('--option', option);
  }

  let cli;
  try {
    cli = await run(args, target);
  } catch (error: unknown) {
    return { ok: false, target, configPath, error: cliNotFound(error) };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cli.stdout);
  } catch {
    parsed = undefined;
  }

  const fields = routeFields(parsed);

  if (fields !== null) {
    return {
      ok: cli.code === 0 && fields.status === 'success',
      target,
      configPath,
      ...fields,
      cliExitCode: cli.code,
    };
  }

  if (cli.code !== 0) {
    return {
      ok: false,
      target,
      configPath,
      cliExitCode: cli.code,
      error: {
        code: 'CALL_FAILED',
        message: failureMessage(cli.stderr, cli.stdout, `brud call exited with ${String(cli.code)}`),
      },
    };
  }

  return {
    ok: false,
    target,
    configPath,
    cliExitCode: cli.code,
    error: {
      code: 'CALL_OUTPUT_INVALID',
      message: 'brud call did not print the expected JSON route result',
    },
  };
}

/** The client presets `brud connect` accepts, in CLI order. */
export const CONNECT_CLIENTS = [
  'claude',
  'claude-code',
  'cursor',
  'windsurf',
  'antigravity',
  'kilo',
  'hermes',
  'zed',
  'dsh',
  'deepseek',
  'cline',
] as const;

/** One client preset `brud connect` accepts. */
export type ConnectClient = (typeof CONNECT_CLIENTS)[number];

/** What `brud_connect` accepts. */
export interface ConnectInput {
  /** The project directory to run in (the CLI's cwd). */
  readonly path: string;
  /** The client preset to configure. */
  readonly client: ConnectClient;
  /** Write the user-global client config instead of the project-local one. */
  readonly global?: boolean;
  /** Overwrite an existing entry that points at a different app. */
  readonly force?: boolean;
  /** Brud daemon home directory, mirroring `--home`. */
  readonly home?: string;
  /** Server entry name, mirroring `--name`. */
  readonly name?: string;
  /** Explicit client config file, mirroring `--config-file`. */
  readonly configFile?: string;
  /** HTTP MCP endpoint instead of stdio, mirroring `--url`. */
  readonly url?: string;
  /** Token file for HTTP mode, mirroring `--token-file`. */
  readonly tokenFile?: string;
  /** Composition path, mirroring `--config`. */
  readonly config?: string;
}

/** What `brud_connect` returns: the CLI's connect result plus exit metadata. */
export interface ConnectResult {
  readonly ok: boolean;
  readonly target: string;
  readonly client?: string;
  readonly mode?: string;
  readonly serverName?: string;
  readonly configPath?: string;
  readonly url?: string;
  readonly envVar?: string;
  readonly tokenFile?: string;
  readonly backupPath?: string;
  readonly cliExitCode?: number | null;
  readonly error?: AgentError;
}

/** Options for tests and embedding. */
export interface ConnectOptions {
  readonly run?: BrudCliRunner;
}

/**
 * Runs `brud connect <client> --json`, writing the client's MCP config and
 * returning the preset, written path, mode, and any backup path.
 */
export async function runBrudConnect(input: ConnectInput, options: ConnectOptions = {}): Promise<ConnectResult> {
  const run = options.run ?? runBrudCli;
  const target = resolve(input.path);
  const args = ['connect', input.client, '--json'];

  if (input.global === true) {
    args.push('--global');
  }
  if (input.force === true) {
    args.push('--force');
  }
  if (input.home !== undefined) {
    args.push('--home', input.home);
  }
  if (input.name !== undefined) {
    args.push('--name', input.name);
  }
  if (input.configFile !== undefined) {
    args.push('--config-file', input.configFile);
  }
  if (input.url !== undefined) {
    args.push('--url', input.url);
  }
  if (input.tokenFile !== undefined) {
    args.push('--token-file', input.tokenFile);
  }
  if (input.config !== undefined) {
    args.push('--config', input.config);
  }

  let cli;
  try {
    cli = await run(args, target);
  } catch (error: unknown) {
    return { ok: false, target, error: cliNotFound(error) };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cli.stdout);
  } catch {
    parsed = undefined;
  }

  if (cli.code === 0 && isRecord(parsed) && parsed.ok === true && typeof parsed.configPath === 'string') {
    return {
      ok: true,
      target,
      ...(typeof parsed.client === 'string' ? { client: parsed.client } : {}),
      ...(typeof parsed.mode === 'string' ? { mode: parsed.mode } : {}),
      ...(typeof parsed.serverName === 'string' ? { serverName: parsed.serverName } : {}),
      configPath: parsed.configPath,
      ...(typeof parsed.url === 'string' ? { url: parsed.url } : {}),
      ...(typeof parsed.envVar === 'string' ? { envVar: parsed.envVar } : {}),
      ...(typeof parsed.tokenFile === 'string' ? { tokenFile: parsed.tokenFile } : {}),
      ...(typeof parsed.backupPath === 'string' ? { backupPath: parsed.backupPath } : {}),
      cliExitCode: cli.code,
    };
  }

  if (cli.code !== 0) {
    return {
      ok: false,
      target,
      cliExitCode: cli.code,
      error: {
        code: 'CONNECT_FAILED',
        message: failureMessage(cli.stderr, cli.stdout, `brud connect exited with ${String(cli.code)}`),
      },
    };
  }

  return {
    ok: false,
    target,
    cliExitCode: cli.code,
    error: {
      code: 'CONNECT_OUTPUT_INVALID',
      message: 'brud connect did not print the expected JSON result',
    },
  };
}
