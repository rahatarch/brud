/** How an operation accepts an argument binding. */
export type ParameterPresence = 'required' | 'optional' | 'defaulted' | 'variadic';

/** Whether a declared type resolved locally, was opaque, or was not declared. */
export type TypeResolution = 'resolved' | 'opaque' | 'absent';

/**
 * A declared type as written in the source. `text` is the type notation;
 * `resolution` records whether the frontend could resolve it locally.
 */
export interface TypeRepresentation {
  readonly text: string;
  readonly resolution: TypeResolution;
}

/** A JSON Schema draft-07 primitive type name. */
export type JsonSchemaType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null';

/**
 * A JSON Schema draft-07 fragment holding the keywords this compiler emits.
 * An imported type that cannot be resolved locally becomes an opaque object
 * schema with `additionalProperties: true`.
 */
export interface JsonSchema {
  readonly type?: JsonSchemaType | readonly JsonSchemaType[];
  readonly description?: string;
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean | JsonSchema;
  readonly items?: JsonSchema;
  readonly enum?: readonly (string | number | boolean | null)[];
  readonly const?: string | number | boolean | null;
  readonly anyOf?: readonly JsonSchema[];
  readonly allOf?: readonly JsonSchema[];
  readonly format?: string;
}

/** The form of a parameter's default value expression. */
export type DefaultValueKind = 'literal' | 'expression';

/** A parameter default value, carried as its source text. */
export interface DefaultValue {
  readonly text: string;
  readonly kind: DefaultValueKind;
}

/** Documentation attached to an operation, tagged with where it came from. */
export interface DocumentationProvenance {
  readonly source: 'host-documentation';
  readonly text: string;
  readonly tags?: readonly string[];
}

/** One ordered parameter binding of an operation signature. */
export interface BindingParameter {
  readonly identifier: string;
  readonly presence: ParameterPresence;
  readonly type: TypeRepresentation;
  readonly defaultValue?: DefaultValue;
  readonly documentation?: DocumentationProvenance;
  readonly schema?: JsonSchema;
}

/** Where a symbol is declared in its source unit. */
export interface SourceLocation {
  readonly path: string;
  readonly line: number;
  readonly column: number;
}

/** The statically derived signature of one exported operation. */
export interface OperationSignature {
  readonly name: string;
  readonly bindings: readonly BindingParameter[];
  readonly returnType: TypeRepresentation;
  readonly location: SourceLocation;
  readonly documentation?: DocumentationProvenance;
  readonly inputSchema?: JsonSchema;
  readonly profile?: AdapterProfile;
  readonly profileEvidence?: ProfileEvidence;
  readonly profileWitness?: string;
}

/** Why a profile was chosen: a structural contract, configuration, or the default. */
export type ProfileEvidence = 'default' | 'express-contract' | 'fastify-contract' | 'configured' | 'setup-hook';

/** Which profile to force for a named operation. */
export interface ProfileAssignment {
  readonly profile: AdapterProfile;
}

/** Operator-provided profile choices. Any name not listed is classified structurally. */
export interface ProfileConfig {
  readonly operations?: Readonly<Record<string, ProfileAssignment>>;
  readonly setupHooks?: readonly string[];
}

/** The shape of delegation assigned to an operation. */
export type AdapterProfile = 'D' | 'W' | 'L';

/** Every adapter profile, in classification order. */
export const ADAPTER_PROFILES = ['D', 'W', 'L'] as const;

/** The native format family of a source unit and its mirrored adapter. */
export type FormatFamily = 'typescript' | 'javascript' | 'esm' | 'commonjs';

/** Formal compiler diagnostics; the wire value a refusal records. */
export const WRAP_ERROR_CODES = [
  'WRAP_COLLISION_STEM',
  'WRAP_COLLISION_CASE',
  'WRAP_PATH_ESCAPE',
  'WRAP_UNSUPPORTED_FORMAT',
  'WRAP_UNSUPPORTED_DYNAMIC_EXPORT',
  'WRAP_CROSS_UNIT_EXPORT',
  'WRAP_INVALID_SYNTAX',
  'WRAP_DUPLICATE_OPERATION',
  'WRAP_OVERLOAD_UNREPRESENTABLE',
  'WRAP_UNNAMEABLE_OPERATION',
  'WRAP_EMPTY_CLASS',
  'WRAP_INTERNAL_SYMBOL',
  'WRAP_NON_CALLABLE_SYMBOL',
  'WRAP_AMBIGUOUS_WEB_CONTRACT',
  'WRAP_PUBLICATION_FAILED',
] as const;

/** A formal wrap compiler error code. */
export type WrapErrorCode = (typeof WRAP_ERROR_CODES)[number];

/** A recorded refusal or omission, naming the paths it concerns. */
export interface WrapDiagnostic {
  readonly code: WrapErrorCode;
  readonly message: string;
  readonly paths: readonly string[];
}

/** A refused compilation, carrying its formal code and the paths involved. */
export class WrapCompileError extends Error {
  public readonly code: WrapErrorCode;
  public readonly paths: readonly string[];

  public constructor(code: WrapErrorCode, message: string, paths: readonly string[] = []) {
    super(message);
    this.name = 'WrapCompileError';
    this.code = code;
    this.paths = [...paths];
  }
}

/** Why an exported symbol did not reach the emitted operation set. */
export interface SkippedOperation {
  readonly name: string;
  readonly reason: WrapErrorCode;
  readonly detail?: string;
}

/** Whether a unit's interface was fully discovered. */
export type UnitParseStatus = 'parsed' | 'unparseable';

/** The normalized-interface contract version this compiler implements. */
export const NIR_VERSION = '1' as const;

/** The normalized-interface contract version type. */
export type NirVersion = typeof NIR_VERSION;

/** Deterministic provenance of one unit record; never reads a clock or ambient state. */
export interface GenerationMetadata {
  readonly nirVersion: NirVersion;
  readonly frontend: string;
  readonly compilerFingerprint: string;
}

/** The normalized interface representation of one source unit. */
export interface NormalizedInterfaceRepresentation {
  readonly unitId: string;
  readonly path: string;
  readonly formatFamily: FormatFamily;
  readonly operations: readonly OperationSignature[];
  readonly skipped: readonly SkippedOperation[];
  readonly parseStatus: UnitParseStatus;
  readonly diagnostics: readonly WrapDiagnostic[];
  readonly generation: GenerationMetadata;
}

/** The source text and provenance of one unit handed to the scanner. */
export interface UnitSource {
  readonly path: string;
  readonly text: string;
  readonly formatFamily: FormatFamily;
}

/** One generated participant source file and the unit it mirrors. */
export interface EmittedArtifact {
  readonly path: string;
  readonly sourcePath: string;
  readonly formatFamily: FormatFamily;
  readonly content: string;
}

/** One entry of the composition's `services` list. */
export interface CompositionServiceEntry {
  readonly path: string;
}

/** A composition configuration that registers the generated participants. */
export interface CompositionManifest {
  readonly services: readonly CompositionServiceEntry[];
}

/** A per-profile operation tally. */
export interface ProfileTally {
  readonly D: number;
  readonly W: number;
  readonly L: number;
}

/** One operation as recorded for a cached unit: its name and resolved profile. */
export interface CachedOperation {
  readonly name: string;
  readonly profile: AdapterProfile;
}

/**
 * One cached unit result. The key identifies the exact path, content and
 * compiler configuration; the digests let a hit be verified before its bytes
 * are reused.
 */
export interface UnitCacheEntry {
  readonly unitKey: string;
  readonly path: string;
  readonly artifactPath: string;
  readonly contentDigest: string;
  readonly artifactDigest: string;
  readonly generation: GenerationMetadata;
  /** The emitted bytes, kept so a hit can be verified and materialized without recompiling. */
  readonly content: string;
  /** The unit's operations, kept so a hit can summarize and project them without rescanning. */
  readonly operations: readonly CachedOperation[];
}
