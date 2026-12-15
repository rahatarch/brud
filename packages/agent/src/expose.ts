import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { runBrudCli, type BrudCliRunner } from './brud-cli.js';
import { agentPaths, type AgentError } from './understand.js';

const SCHEMA_VERSION = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readJson(path: string): Promise<unknown | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

async function readJsonRequired(path: string, code: string, label: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw Object.assign(new Error(`${label} not found at ${path}`), { code });
    }
    throw Object.assign(new Error(`${label} at ${path} is not valid JSON`), { code });
  }
}

/** What `brud_wrap` accepts. */
export interface WrapInput {
  readonly path: string;
}

/** What `brud_wrap` returns. */
export interface WrapResult {
  readonly ok: boolean;
  readonly target: string;
  readonly exposedCount: number;
  readonly noOp: boolean;
  readonly allowListPath: string | null;
  readonly mcpConfigPath: string;
  readonly cliSummary?: unknown;
  readonly cliExitCode?: number | null;
  readonly error?: AgentError;
}

/** Options for tests and embedding. */
export interface ExposeOptions {
  readonly run?: BrudCliRunner;
  readonly now?: () => Date;
}

/**
 * The kind word the CLI derives from a source path: the basename stem, lower
 * cased, hyphenated, then stripped of hyphens (for example `InvoiceService.ts`
 * becomes `invoiceservice`). Mirrors `kindName` in the wrap compiler.
 */
export function kindFromFile(file: string): string {
  const base = file.replace(/\\/gu, '/').split('/').pop() ?? file;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;

  return stem
    .replace(/([a-z0-9])([A-Z])/gu, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .replace(/-/gu, '') || 'unit';
}

/** The `kind.operation` allow-list key for one expose judgment. */
export function allowListKey(operation: string, file: string): string | null {
  const name = operation.trim().replace(/\(\)$/u, '');
  if (name === '') {
    return null;
  }
  return `${kindFromFile(file)}.${name}`;
}

async function readExposeKeys(target: string): Promise<{ readonly keys: string[]; readonly judgmentsPath: string }> {
  const judgmentsPath = agentPaths(target).judgmentsPath;
  const document = await readJsonRequired(judgmentsPath, 'NOT_JUDGED', 'judgments file');

  if (!isRecord(document) || !Array.isArray(document.judgments)) {
    throw Object.assign(new Error(`judgments file at ${judgmentsPath} has no judgments array`), { code: 'INVALID_JUDGMENTS' });
  }

  const keys = new Set<string>();
  for (const entry of document.judgments) {
    if (!isRecord(entry) || entry.decision !== 'expose') {
      continue;
    }
    if (typeof entry.operation !== 'string' || typeof entry.file !== 'string') {
      continue;
    }
    const key = allowListKey(entry.operation, entry.file);
    if (key !== null) {
      keys.add(key);
    }
  }

  return { keys: [...keys].sort(), judgmentsPath };
}

function errorResult(target: string, mcpConfigPath: string, error: AgentError): WrapResult {
  return {
    ok: false,
    target,
    exposedCount: 0,
    noOp: false,
    allowListPath: null,
    mcpConfigPath,
    error,
  };
}

/**
 * Runs `brud wrap <target> --mcp --allow-list <file> --json`, translating the
 * expose decisions in `.brudos/judgments.json` into the plain `kind.operation`
 * array the CLI accepts. No expose decisions means no wrap run.
 */
export async function runBrudWrap(input: WrapInput, options: ExposeOptions = {}): Promise<WrapResult> {
  const run = options.run ?? runBrudCli;
  const target = resolve(input.path);
  const mcpConfigPath = join(target, 'brud.mcp.json');

  let keys: string[];
  try {
    const read = await readExposeKeys(target);
    keys = read.keys;
  } catch (error: unknown) {
    const code = (error as { code?: unknown }).code;
    return errorResult(target, mcpConfigPath, {
      code: typeof code === 'string' ? code : 'NOT_JUDGED',
      message: error instanceof Error ? error.message : String(error),
    });
  }

  if (keys.length === 0) {
    return {
      ok: true,
      target,
      exposedCount: 0,
      noOp: true,
      allowListPath: null,
      mcpConfigPath,
    };
  }

  const allowListPath = join(agentPaths(target).stateDir, 'wrap-allow-list.json');
  await mkdir(agentPaths(target).stateDir, { recursive: true });
  await writeFile(allowListPath, `${JSON.stringify(keys, null, 2)}\n`, 'utf8');

  const args = ['wrap', '.', '--mcp', '--allow-list', allowListPath, '--json'];
  let cli;
  try {
    cli = await run(args, target);
  } catch (error: unknown) {
    return errorResult(target, mcpConfigPath, {
      code: 'CLI_NOT_FOUND',
      message: `could not run the Brud CLI: ${error instanceof Error ? error.message : String(error)}. Put "brud" on PATH or set BRUD_CLI_PATH to its dist/cli.js.`,
    });
  }

  if (cli.code !== 0) {
    return {
      ok: false,
      target,
      exposedCount: keys.length,
      noOp: false,
      allowListPath,
      mcpConfigPath,
      cliExitCode: cli.code,
      error: {
        code: 'WRAP_FAILED',
        message: (cli.stderr.trim() || cli.stdout.trim() || `brud wrap exited with ${String(cli.code)}`).slice(0, 2000),
      },
    };
  }

  let cliSummary: unknown;
  try {
    cliSummary = JSON.parse(cli.stdout);
  } catch {
    return {
      ok: false,
      target,
      exposedCount: keys.length,
      noOp: false,
      allowListPath,
      mcpConfigPath,
      cliExitCode: cli.code,
      error: { code: 'WRAP_OUTPUT_INVALID', message: 'brud wrap did not print the expected JSON summary' },
    };
  }

  const written = await readJson(mcpConfigPath);
  if (written === undefined) {
    return {
      ok: false,
      target,
      exposedCount: keys.length,
      noOp: false,
      allowListPath,
      mcpConfigPath,
      cliSummary,
      cliExitCode: cli.code,
      error: { code: 'WRAP_NO_MCP_CONFIG', message: `brud wrap did not write ${mcpConfigPath}` },
    };
  }

  return {
    ok: true,
    target,
    exposedCount: keys.length,
    noOp: false,
    allowListPath,
    mcpConfigPath,
    cliSummary,
    cliExitCode: cli.code,
  };
}

/** What `brud_list_exposed` accepts. */
export interface ListExposedInput {
  readonly path: string;
}

/** One entry in the written MCP policy. */
export interface ExposedEntry {
  readonly key: string;
  readonly kind: string;
  readonly operation: string;
  readonly toolName: string | null;
  readonly risk: 'allow' | 'ask' | 'block';
  readonly exposed: boolean;
}

/** What `brud_list_exposed` returns. */
export interface ListExposedResult {
  readonly ok: boolean;
  readonly target: string;
  readonly mcpConfigPath: string;
  readonly compositionPath: string;
  readonly defaultRisk: 'allow' | 'ask' | 'block' | null;
  readonly expose: readonly string[];
  readonly hide: readonly string[];
  readonly entries: readonly ExposedEntry[];
  readonly composition: {
    readonly services: readonly { readonly path: string; readonly official?: boolean }[];
  } | null;
  readonly error?: AgentError;
}

function riskLevel(value: unknown): 'allow' | 'ask' | 'block' | null {
  return value === 'allow' || value === 'ask' || value === 'block' ? value : null;
}

function sanitizeToolSegment(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9_-]/gu, '_');
}

function entryFor(key: string, risk: 'allow' | 'ask' | 'block'): ExposedEntry {
  const dot = key.indexOf('.');
  const kind = dot === -1 ? key : key.slice(0, dot);
  const operation = dot === -1 ? '' : key.slice(dot + 1);
  const isPattern = key.includes('*');

  return {
    key,
    kind,
    operation,
    toolName: isPattern ? null : `${sanitizeToolSegment(kind)}_${sanitizeToolSegment(operation)}`,
    risk,
    exposed: risk !== 'block',
  };
}

/**
 * Reads the written `brud.mcp.json` and the composition to report what is
 * actually exposed. Read-only: nothing is written.
 */
export async function runBrudListExposed(input: ListExposedInput): Promise<ListExposedResult> {
  const target = resolve(input.path);
  const mcpConfigPath = join(target, 'brud.mcp.json');
  const compositionPath = join(target, 'brud.config.json');
  const base = {
    target,
    mcpConfigPath,
    compositionPath,
    defaultRisk: null,
    expose: [] as readonly string[],
    hide: [] as readonly string[],
    entries: [] as readonly ExposedEntry[],
    composition: null,
  };

  let document: unknown;
  try {
    document = await readJsonRequired(mcpConfigPath, 'NOT_WRAPPED', 'MCP config');
  } catch (error: unknown) {
    const code = (error as { code?: unknown }).code;
    return {
      ok: false,
      ...base,
      error: { code: typeof code === 'string' ? code : 'NOT_WRAPPED', message: error instanceof Error ? error.message : String(error) },
    };
  }

  if (!isRecord(document)) {
    return { ok: false, ...base, error: { code: 'INVALID_MCP_CONFIG', message: 'brud.mcp.json must be a JSON object' } };
  }

  const root = isRecord(document.mcp) ? document.mcp : document;
  const riskMap = isRecord(root.risk) ? root.risk : {};
  const entries: ExposedEntry[] = [];

  for (const [key, value] of Object.entries(riskMap)) {
    const risk = riskLevel(value);
    if (risk !== null) {
      entries.push(entryFor(key, risk));
    }
  }
  entries.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));

  const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

  let composition: ListExposedResult['composition'] = null;
  const compositionValue = await readJson(compositionPath).catch(() => undefined);
  if (isRecord(compositionValue) && Array.isArray(compositionValue.services)) {
    const services = compositionValue.services
      .filter(isRecord)
      .filter((service) => typeof service.path === 'string')
      .map((service) => ({
        path: service.path as string,
        ...(typeof service.official === 'boolean' ? { official: service.official } : {}),
      }));
    composition = { services };
  }

  return {
    ok: true,
    target,
    mcpConfigPath,
    compositionPath,
    defaultRisk: riskLevel(root.defaultRisk),
    expose: listOf(root.expose),
    hide: listOf(root.hide),
    entries,
    composition,
  };
}

/** The schema version written by the expose-phase files this module owns. */
export const EXPOSE_SCHEMA_VERSION = SCHEMA_VERSION;
