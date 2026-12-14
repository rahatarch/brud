export class InjectionGuardError extends Error {
  readonly code = 'MCP_INJECTION_REJECTED';

  constructor(message: string) {
    super(message);
    this.name = 'InjectionGuardError';
  }
}

export class SchemaValidationError extends Error {
  readonly code = 'MCP_SCHEMA_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'SchemaValidationError';
  }
}

const IDENTIFIER_PATTERN = /^[a-z][a-z0-9_.-]*$/;
const KEY_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_.-]*$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const INJECTION_TOKENS = ['[END]', '[/BRUD]', '[BRUD]', '[CALL'];
const BRACE_CLOSE_TAG_PATTERN = /\{\/[a-zA-Z0-9_.-]+\}/;

function assertSafeIdentifier(value: string, label: string): void {
  if (!IDENTIFIER_PATTERN.test(value)) {
    throw new InjectionGuardError(`Invalid ${label}: "${value}"`);
  }
}

function assertNoInjectionTokens(text: string, context: string): void {
  if (/[\r\n]/.test(text)) {
    throw new InjectionGuardError(`Rejected ${context}: raw newline characters are not permitted`);
  }
  for (const token of INJECTION_TOKENS) {
    if (text.includes(token)) {
      throw new InjectionGuardError(`Rejected ${context}: forbidden control token`);
    }
  }
  if (BRACE_CLOSE_TAG_PATTERN.test(text)) {
    throw new InjectionGuardError(`Rejected ${context}: forbidden brace-region closing tag`);
  }
}

/** Whether a property schema selects the `{param}` … `{/param}` form. */
function isProtectedProperty(schema: unknown): boolean {
  return typeof schema === 'object'
    && schema !== null
    && !Array.isArray(schema)
    && (schema as Record<string, unknown>).protected === true;
}

/** The declared properties of an operation input schema, when present. */
function schemaProperties(inputSchema?: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const properties = inputSchema?.properties;
  return typeof properties === 'object' && properties !== null && !Array.isArray(properties)
    ? properties as Record<string, unknown>
    : {};
}

/**
 * Encodes the body of a protected parameter.
 *
 * The body is literal text, so newlines and the tokens that are inert inside a
 * brace region are allowed. The block's own closing tag is not: it would end
 * the region early, and nothing after it can be made safe.
 */
function encodeProtectedValue(value: unknown, key: string): string {
  if (typeof value !== 'string') {
    throw new SchemaValidationError(`Protected argument "${key}" must be a string`);
  }
  if (value.includes(`{/${key}}`)) {
    throw new InjectionGuardError(`Rejected protected argument "${key}": the body contains its own closing tag`);
  }
  return value;
}

function validateKeysAgainstSchema(
  args: Record<string, unknown>,
  inputSchema?: Readonly<Record<string, unknown>>,
): void {
  const properties = inputSchema?.properties;
  const hasProperties = typeof properties === 'object' && properties !== null && !Array.isArray(properties);
  const allowedKeys = hasProperties ? new Set(Object.keys(properties as Record<string, unknown>)) : null;
  const allowAdditional = inputSchema?.additionalProperties === true;

  for (const key of Object.keys(args)) {
    if (FORBIDDEN_KEYS.has(key) || !KEY_PATTERN.test(key)) {
      throw new SchemaValidationError(`Invalid argument key: "${key}"`);
    }
    assertNoInjectionTokens(key, `argument key "${key}"`);

    if (allowedKeys && !allowAdditional && !allowedKeys.has(key)) {
      throw new SchemaValidationError(`Unexpected argument key "${key}" not declared in inputSchema`);
    }
  }

  const required = inputSchema?.required;
  if (Array.isArray(required)) {
    for (const reqKey of required) {
      if (typeof reqKey === 'string' && !(reqKey in args)) {
        throw new SchemaValidationError(`Missing required argument "${reqKey}"`);
      }
    }
  }
}

function encodeParamValue(value: unknown, key: string): string {
  if (value === undefined) {
    throw new SchemaValidationError(`Argument "${key}" cannot be undefined`);
  }
  if (typeof value === 'string') {
    assertNoInjectionTokens(value, `argument "${key}"`);
    return value;
  }
  if (
    value === null
    || typeof value === 'number'
    || typeof value === 'boolean'
    || Array.isArray(value)
    || typeof value === 'object'
  ) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new SchemaValidationError(`Argument "${key}" must be a finite number`);
    }
    const serialized = JSON.stringify(value);
    assertNoInjectionTokens(serialized, `argument "${key}"`);
    return serialized;
  }
  throw new SchemaValidationError(`Unsupported argument type for "${key}"`);
}

/**
 * Serializes a single MCP tool call into a Brud `[BRUD]` document (`maxOperations: 1`).
 * Rejects control tokens, raw newlines, prototype-pollution keys, and undeclared schema keys.
 *
 * A parameter marked `protected: true` in `inputSchema` is written as a
 * `{param}` … `{/param}` block, because the kernel refuses that parameter in
 * the one-line form. Every other parameter stays one line.
 */
export function serializeBrudCall(
  kind: string,
  operation: string,
  args: Record<string, unknown> = {},
  inputSchema?: Readonly<Record<string, unknown>>,
  injectedParams?: Readonly<Record<string, unknown>>,
): string {
  assertSafeIdentifier(kind, 'kind');
  assertSafeIdentifier(operation, 'operation');
  validateKeysAgainstSchema(args, inputSchema);

  const merged: Record<string, unknown> = { ...args, ...(injectedParams ?? {}) };
  const properties = schemaProperties(inputSchema);
  const lines: string[] = ['[BRUD]', `[CALL ${kind} ${operation}]`];
  for (const key of Object.keys(merged).sort()) {
    if (isProtectedProperty(properties[key])) {
      const body = encodeProtectedValue(merged[key], key);
      lines.push(`{${key}}`, body, `{/${key}}`);
      continue;
    }
    const encoded = encodeParamValue(merged[key], key);
    lines.push(`${key}: ${encoded}`);
  }
  lines.push('[END]', '[/BRUD]');
  return lines.join('\n');
}

function expectedTypeOf(propSchema: unknown): string | undefined {
  if (typeof propSchema !== 'object' || propSchema === null || Array.isArray(propSchema)) {
    return undefined;
  }
  const typeVal = (propSchema as Record<string, unknown>).type;
  return typeof typeVal === 'string' ? typeVal : undefined;
}

/**
 * Decodes string Brud parameters back into typed JSON values (`number`, `boolean`,
 * `null`, `array`, `object`, `string`) using the operation's `inputSchema`.
 */
export function decodeBrudParams(
  rawParams: Readonly<Record<string, string>>,
  inputSchema?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const properties = (
    typeof inputSchema?.properties === 'object'
    && inputSchema.properties !== null
    && !Array.isArray(inputSchema.properties)
  )
    ? (inputSchema.properties as Record<string, unknown>)
    : {};

  const decoded: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(rawParams)) {
    if (isProtectedProperty(properties[key])) {
      decoded[key] = raw;
      continue;
    }
    const expected = expectedTypeOf(properties[key]);
    if (expected === 'string') {
      decoded[key] = raw;
      continue;
    }
    if (expected === 'number' || expected === 'integer') {
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        throw new SchemaValidationError(`Parameter "${key}" is not a valid ${expected}`);
      }
      decoded[key] = num;
      continue;
    }
    if (expected === 'boolean') {
      if (raw === 'true') {
        decoded[key] = true;
        continue;
      }
      if (raw === 'false') {
        decoded[key] = false;
        continue;
      }
      throw new SchemaValidationError(`Parameter "${key}" is not a valid boolean`);
    }
    if (expected === 'null') {
      if (raw !== 'null') {
        throw new SchemaValidationError(`Parameter "${key}" is not null`);
      }
      decoded[key] = null;
      continue;
    }
    if (expected === 'array' || expected === 'object') {
      decoded[key] = JSON.parse(raw);
      continue;
    }
    // No explicit schema type: preserve JSON literals if valid, otherwise string
    if (raw === 'null') {
      decoded[key] = null;
    } else if (raw === 'true') {
      decoded[key] = true;
    } else if (raw === 'false') {
      decoded[key] = false;
    } else if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
      decoded[key] = Number(raw);
    } else if ((raw.startsWith('{') && raw.endsWith('}')) || (raw.startsWith('[') && raw.endsWith(']'))) {
      try {
        decoded[key] = JSON.parse(raw);
      } catch {
        decoded[key] = raw;
      }
    } else {
      decoded[key] = raw;
    }
  }
  return decoded;
}
