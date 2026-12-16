import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { runBrudCli, type BrudCliRunner } from './brud-cli.js';
import type { AgentError } from './understand.js';

/** What `brud_inspect` accepts. */
export interface InspectInput {
  /** The project directory, or the composition file itself. */
  readonly path: string;
  /** Capability probes, mirroring `brud inspect --cap` (repeatable). */
  readonly capabilities?: readonly string[];
}

/** One participant the kernel reports. */
export interface InspectParticipant {
  readonly id: string;
  readonly tier: string;
  readonly initialized: boolean;
}

/** One kind the kernel reports. */
export interface InspectKind {
  readonly kind: string;
  readonly description?: string;
  readonly operations?: unknown;
}

/** One exposure with its resolved capability probes. */
export interface InspectExposure {
  readonly name: string;
  readonly capabilities: readonly string[];
  readonly resolves: { readonly none: boolean; readonly policy: boolean; readonly given?: boolean };
}

/** One package entry in the composition. */
export interface InspectPackage {
  readonly id?: string;
  readonly path: string;
  readonly official: boolean;
  readonly requires: { readonly official: boolean; readonly powers: readonly string[] } | null;
  readonly exposures: readonly InspectExposure[];
}

/** What `brud_inspect` returns. */
export interface InspectResult {
  readonly ok: boolean;
  readonly target: string;
  readonly configPath: string;
  readonly participants: readonly InspectParticipant[];
  readonly kinds: readonly InspectKind[];
  readonly packages: readonly InspectPackage[];
  readonly findings?: unknown;
  readonly cliExitCode?: number | null;
  readonly error?: AgentError;
}

/** Options for tests and embedding. */
export interface InspectOptions {
  readonly run?: BrudCliRunner;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** Resolves a project directory or a composition file to both. */
export function resolveInspectTarget(input: string): { readonly projectDir: string; readonly configPath: string } {
  const absolute = resolve(input);
  let isDirectory = false;

  try {
    isDirectory = statSync(absolute).isDirectory();
  } catch {
    isDirectory = !absolute.endsWith('.json');
  }

  return isDirectory
    ? { projectDir: absolute, configPath: join(absolute, 'brud.config.json') }
    : { projectDir: dirname(absolute), configPath: absolute };
}

function asParticipant(value: unknown): InspectParticipant | null {
  if (!isRecord(value) || typeof value.id !== 'string') {
    return null;
  }
  return {
    id: value.id,
    tier: typeof value.tier === 'string' ? value.tier : '',
    initialized: value.initialized === true,
  };
}

function asKind(value: unknown): InspectKind | null {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    return null;
  }
  return {
    kind: value.kind,
    ...(typeof value.description === 'string' ? { description: value.description } : {}),
    ...(value.operations !== undefined ? { operations: value.operations } : {}),
  };
}

function asExposure(value: unknown): InspectExposure | null {
  if (!isRecord(value) || typeof value.name !== 'string') {
    return null;
  }
  const resolves = isRecord(value.resolves) ? value.resolves : {};
  return {
    name: value.name,
    capabilities: strings(value.capabilities),
    resolves: {
      none: resolves.none === true,
      policy: resolves.policy === true,
      ...(typeof resolves.given === 'boolean' ? { given: resolves.given } : {}),
    },
  };
}

function asPackage(value: unknown): InspectPackage | null {
  if (!isRecord(value) || typeof value.path !== 'string') {
    return null;
  }
  const requires = isRecord(value.requires)
    ? { official: value.requires.official === true, powers: strings(value.requires.powers) }
    : null;

  return {
    ...(typeof value.id === 'string' ? { id: value.id } : {}),
    path: value.path,
    official: value.official === true,
    requires,
    exposures: Array.isArray(value.exposures)
      ? value.exposures.map(asExposure).filter((entry): entry is InspectExposure => entry !== null)
      : [],
  };
}

function failureMessage(parsed: unknown, stderr: string): string {
  if (isRecord(parsed) && Array.isArray(parsed.findings)) {
    const failed = parsed.findings.find((finding) => isRecord(finding) && finding.status === 'fail');
    if (isRecord(failed)) {
      const cause = typeof failed.cause === 'string' ? failed.cause : undefined;
      const title = typeof failed.title === 'string' ? failed.title : undefined;
      const text = [title, cause].filter((part): part is string => part !== undefined && part.length > 0).join(': ');
      if (text !== '') {
        return text;
      }
    }
  }

  return stderr.trim() || 'brud inspect failed';
}

function errorResult(target: string, configPath: string, error: AgentError): InspectResult {
  return { ok: false, target, configPath, participants: [], kinds: [], packages: [], error };
}

/**
 * Runs `brud inspect <config> --json` (read-only) and returns the project's
 * participants, kinds, and package exposures. The composition is booted by the
 * CLI in a scratch kernel; the agent itself never boots anything.
 */
export async function runBrudInspect(input: InspectInput, options: InspectOptions = {}): Promise<InspectResult> {
  const run = options.run ?? runBrudCli;
  const { projectDir, configPath } = resolveInspectTarget(input.path);

  if (!existsSync(configPath)) {
    return errorResult(projectDir, configPath, {
      code: 'NO_COMPOSITION',
      message: `No composition found at ${configPath}. Create one with brud init or pass the composition file.`,
    });
  }

  const args = ['inspect', configPath, '--json'];
  for (const capability of input.capabilities ?? []) {
    args.push('--cap', capability);
  }

  let cli;
  try {
    cli = await run(args, projectDir);
  } catch (error: unknown) {
    return errorResult(projectDir, configPath, {
      code: 'CLI_NOT_FOUND',
      message: `could not run the Brud CLI: ${error instanceof Error ? error.message : String(error)}. Put "brud" on PATH or set BRUD_CLI_PATH to its dist/cli.js.`,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cli.stdout);
  } catch {
    parsed = undefined;
  }

  if (cli.code !== 0) {
    return {
      ok: false,
      target: projectDir,
      configPath,
      participants: [],
      kinds: [],
      packages: [],
      ...(isRecord(parsed) && parsed.findings !== undefined ? { findings: parsed.findings } : {}),
      cliExitCode: cli.code,
      error: { code: 'INSPECT_FAILED', message: failureMessage(parsed, cli.stderr) },
    };
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.participants) || !Array.isArray(parsed.kinds)) {
    return {
      ok: false,
      target: projectDir,
      configPath,
      participants: [],
      kinds: [],
      packages: [],
      cliExitCode: cli.code,
      error: { code: 'INSPECT_OUTPUT_INVALID', message: 'brud inspect did not print the expected JSON (participants and kinds arrays)' },
    };
  }

  return {
    ok: true,
    target: projectDir,
    configPath,
    participants: parsed.participants.map(asParticipant).filter((entry): entry is InspectParticipant => entry !== null),
    kinds: parsed.kinds.map(asKind).filter((entry): entry is InspectKind => entry !== null),
    packages: Array.isArray(parsed.packages)
      ? parsed.packages.map(asPackage).filter((entry): entry is InspectPackage => entry !== null)
      : [],
    cliExitCode: cli.code,
  };
}
