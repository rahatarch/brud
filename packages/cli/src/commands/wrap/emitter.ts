import { posix } from 'node:path';
import ts from 'typescript';
import { mirrorPath } from './topology.js';
import type {
  AdapterProfile,
  CompositionManifest,
  EmittedArtifact,
  FormatFamily,
  JsonSchema,
  NormalizedInterfaceRepresentation,
  OperationSignature,
} from './types.js';

/** Options for emitting mirrored participant source files. */
export interface EmitOptions {
  /** Directory (relative to the host root) the participant files are written under. */
  readonly outputDirectory?: string;
  /** Operations that acquire a resource before any guarded call; the first is called by the guard. */
  readonly setupHooks?: readonly string[];
  /**
   * The path of the source unit the participant imports, relative to the directory
   * the artifact is physically written to. When omitted, the artifact and the host
   * share a root and the mirror layout is correct. When the output directory sits
   * outside the host root, the caller supplies the true import path so the emitted
   * specifier still resolves.
   */
  readonly importFrom?: (sourcePath: string, artifactPath: string) => string;
}

const DEFAULT_OUTPUT_DIRECTORY = '.participants';
const EXPOSURE_NAMESPACE = 'brud.wrap';

interface UnitPathParts {
  readonly segments: readonly string[];
  readonly stem: string;
  readonly extension: string;
}

function splitUnitPath(path: string): UnitPathParts {
  const segments = path.replace(/\\/gu, '/').split('/').filter((segment) => segment !== '' && segment !== '.');
  const file = segments[segments.length - 1] ?? '';
  const dot = file.lastIndexOf('.');
  const hasExtension = dot > 0;

  return {
    segments,
    stem: hasExtension ? file.slice(0, dot) : file,
    extension: hasExtension ? file.slice(dot) : '',
  };
}

/** Turns arbitrary path text into a lower-case, hyphenated identifier segment. */
function identifierSegment(text: string): string {
  return (
    text
      .replace(/([a-z0-9])([A-Z])/gu, '$1-$2')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '') || 'unit'
  );
}

/** A stable, dotted participant id derived from the unit's path. */
export function participantId(unitPath: string): string {
  const parts = splitUnitPath(unitPath);
  const directory = parts.segments.slice(0, -1).map(identifierSegment);

  return ['wrap', ...directory, identifierSegment(parts.stem)].join('.');
}

/** A stable exposure name for the generated participant's dispatch surface. */
export function exposureName(unitPath: string): string {
  const suffix = participantId(unitPath).split('.').slice(1).join('.');

  return `${EXPOSURE_NAMESPACE}.${suffix || 'unit'}`;
}

/** A stable Brud kind word derived from the unit path. */
export function kindName(unitPath: string): string {
  return identifierSegment(splitUnitPath(unitPath).stem).replace(/-/gu, '');
}

/**
 * The relative import specifier from a generated participant file back to its
 * host source unit. Both paths are relative to the host root.
 */
export function relativeImport(fromArtifactPath: string, toSourcePath: string): string {
  const fromSegments = fromArtifactPath.replace(/\\/gu, '/').split('/').filter((segment) => segment !== '');
  const fromDirectory = fromSegments.slice(0, -1);
  const specifier = posix.relative(`/${fromDirectory.join('/')}`, `/${toSourcePath}`);

  return specifier.startsWith('.') ? specifier : `./${specifier}`;
}

/** The import specifier a generated file uses to reach its host source unit. */
function importSpecifier(fromArtifactPath: string, toSourcePath: string): string {
  return relativeImport(fromArtifactPath, toSourcePath);
}

/**
 * Strips TypeScript syntax from emitted participant source. ESM sources stay ESM
 * with their import/export syntax and dynamic imports intact; a `.cjs` source is
 * compiled to CommonJS so Node can load the `.cjs` artifact directly.
 */
function transpileParticipant(source: string, artifactPath: string, sourceExtension: string): string {
  const commonJs = sourceExtension === '.cjs';
  const result = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: commonJs ? ts.ModuleKind.CommonJS : ts.ModuleKind.ESNext,
    },
    fileName: artifactPath,
  });

  return result.outputText;
}

function operationSchema(operation: OperationSignature): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];

  for (const binding of operation.bindings) {
    if (binding.presence === 'variadic') {
      continue;
    }

    properties[binding.identifier] = binding.schema ?? { type: 'object', additionalProperties: true };

    if (binding.presence === 'required') {
      required.push(binding.identifier);
    }
  }

  const schema: { type: 'object'; properties: Record<string, JsonSchema>; required?: string[] } = { type: 'object', properties };

  if (required.length > 0) {
    schema.required = required;
  }

  return schema;
}

function operationSchemaEntries(operations: readonly OperationSignature[]): string {
  if (operations.length === 0) {
    return '{}';
  }

  const entries = operations
    .map((operation) => `  ${quote(operation.name)}: { description: ${quote(`Invokes ${operation.name}`)}, input: ${JSON.stringify(operationSchema(operation))} },`)
    .join('\n');

  return `{\n${entries}\n}`;
}

/** A single-quoted JavaScript string literal, escaping what single quotes require. */
function quote(text: string): string {
  return `'${text.replace(/\\/gu, '\\\\').replace(/'/gu, "\\'").replace(/\n/gu, '\\n')}'`;
}

function argumentArray(operation: OperationSignature): string {
  const names = operation.bindings.map((binding) => binding.identifier);

  if (names.length === 0) {
    return '[]';
  }

  return `[${names.map((name) => `parameters[${quote(name)}]`).join(', ')}]`;
}

function dispatchCase(operation: OperationSignature, profile: AdapterProfile): string {
  const name = quote(operation.name);

  if (profile === 'W') {
    return `    case ${name}: {\n      return await callController(${name}, parameters);\n    }`;
  }

  if (profile === 'L') {
    return `    case ${name}: {\n      await ensureInit();\n      const data = await invokeDirect(${name}, ${argumentArray(operation)});\n      return { status: 'success', data };\n    }`;
  }

  return `    case ${name}: {\n      const data = await invokeDirect(${name}, ${argumentArray(operation)});\n      return { status: 'success', data };\n    }`;
}

function dispatchFunction(operations: readonly OperationSignature[]): string {
  const cases = operations.map((operation) => dispatchCase(operation, operation.profile ?? 'D')).join('\n');

  return `async function dispatch(operation: { name: string; parameters?: Record<string, unknown> }): Promise<{ status: 'success' | 'failed'; data?: unknown; error?: string }> {
  const parameters = operation.parameters ?? {};

  switch (operation.name) {
${cases}
    default:
      return { status: 'failed', error: \`unknown operation: \${operation.name}\` };
  }
}`;
}

function targetResolver(operations: readonly OperationSignature[]): string {
  const usesDotted = operations.some((operation) => operation.name.includes('.'));
  const instances = usesDotted
    ? `\nconst instances: Record<string, unknown> = {};\n\nfunction instanceOf(name: string): unknown {\n  instances[name] ??= new ((host as unknown as Record<string, unknown>)[name] as new () => unknown)();\n\n  return instances[name];\n}`
    : '';

  return `function hostTarget(name: string): unknown {
  return (host as unknown as Record<string, unknown>)[name];
}
${instances}

function resolveTarget(name: string): (...args: unknown[]) => unknown {
  const dot = name.indexOf('.');

  if (dot === -1) {
    return hostTarget(name) as (...args: unknown[]) => unknown;
  }

  const owner = instanceOf(name.slice(0, dot)) as Record<string, unknown>;

  return owner[name.slice(dot + 1)] as (...args: unknown[]) => unknown;
}

async function invokeDirect(name: string, args: unknown[]): Promise<unknown> {
  return await resolveTarget(name)(...args);
}`;
}

function webShim(): string {
  return `interface WebReply {
  status(code: number): WebReply;
  json(body: unknown): WebReply;
  send(body: unknown): WebReply;
}

async function callController(
  name: string,
  parameters: Record<string, unknown>,
): Promise<{ status: 'success' | 'failed'; data?: unknown; error?: string }> {
  let statusCode = 200;
  let settled: { status: 'success' | 'failed'; data?: unknown; error?: string } | undefined;

  const reply: WebReply = {
    status(code: number): WebReply {
      statusCode = code;
      return reply;
    },
    json(body: unknown): WebReply {
      settled = statusCode >= 400 ? { status: 'failed', error: String(body) } : { status: 'success', data: body };
      return reply;
    },
    send(body: unknown): WebReply {
      settled = statusCode >= 400 ? { status: 'failed', error: String(body) } : { status: 'success', data: body };
      return reply;
    },
  };

  const request = {
    body: parameters.body ?? parameters,
    query: parameters.query ?? {},
    params: parameters.params ?? {},
  };

  await resolveTarget(name)(request, reply);

  return settled ?? { status: 'success', data: undefined };
}`;
}

function initGuard(setupHook: string | undefined): string {
  const hookBody = setupHook === undefined
    ? ''
    : `\n\n  const start = hostTarget(${quote(setupHook)});\n\n  if (typeof start === 'function') {\n    await start();\n  }`;

  return `let initialized = false;

async function ensureInit(): Promise<void> {
  if (initialized) {
    return;
  }

  initialized = true;${hookBody}
}`;
}

/** Emits the mirrored participant source for one classified unit. */
export function emitParticipant(nir: NormalizedInterfaceRepresentation, options: EmitOptions = {}): EmittedArtifact {
  const unit = splitUnitPath(nir.path);
  const outputDirectory = (options.outputDirectory ?? DEFAULT_OUTPUT_DIRECTORY).replace(/^\/+|\/+$/gu, '');
  const artifactPath = [outputDirectory, mirrorPath(nir.path).artifactPath]
    .filter((part) => part !== '')
    .join('/');
  const specifier = options.importFrom === undefined
    ? importSpecifier(artifactPath, nir.path)
    : options.importFrom(nir.path, artifactPath);
  const id = participantId(nir.path);
  const exposure = exposureName(nir.path);
  const kind = kindName(nir.path);

  const profiles = nir.operations.map((operation) => operation.profile ?? 'D');
  const hasWeb = profiles.includes('W');
  const hasLifecycle = profiles.includes('L');
  const setupHook = options.setupHooks?.[0];

  const sections: string[] = [
    `// Generated by brud wrap from ${nir.path}. Do not edit by hand; regenerate instead.`,
    `import * as host from ${quote(specifier)};`,
    `const operationSchemas = ${operationSchemaEntries(nir.operations)};`,
    targetResolver(nir.operations),
  ];

  if (hasWeb) {
    sections.push(webShim());
  }

  if (hasLifecycle) {
    sections.push(initGuard(setupHook));
  }

  sections.push(dispatchFunction(nir.operations));

  sections.push(`export async function createService(context) {
  const { defineParticipant } = await import('@brud/sdk/participant');

  return defineParticipant({
    id: ${quote(id)},
    description: ${quote(`Mirrored participant for ${nir.path}`)},
    tier: 'userland',
    exposes: {
      ${quote(exposure)}: {
        version: 1,
        scope: 'any',
        policy: { policyVersion: 2 },
        handle: () => ({ dispatch }),
      },
    },
    kinds: [
      {
        kind: ${quote(kind)},
        exposure: ${quote(exposure)},
        operations: operationSchemas,
        permission: { policyVersion: 2 },
      },
    ],
    create: () => ({}),
  })(context);
}`);

  return {
    path: artifactPath,
    sourcePath: nir.path,
    formatFamily: nir.formatFamily,
    content: transpileParticipant(`${sections.join('\n\n')}\n`, artifactPath, unit.extension),
  };
}

/** Emits every mirrored participant source for a classified unit set, sorted by source path. */
export function emitParticipants(nirs: readonly NormalizedInterfaceRepresentation[], options: EmitOptions = {}): EmittedArtifact[] {
  return [...nirs]
    .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
    .map((nir) => emitParticipant(nir, options));
}

/** Builds the composition configuration that registers every generated participant. */
export function composeManifest(artifacts: readonly EmittedArtifact[]): CompositionManifest {
  return {
    services: [...artifacts]
      .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
      .map((artifact) => ({ path: artifact.path })),
  };
}
