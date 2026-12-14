import type { KindDeclaration } from '@brud/kernel';
import { SdkError } from '../core/errors.js';

export interface DispatchOperation {
  readonly kind: string;
  readonly name: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function castNumber(key: string, value: unknown, integerOnly: boolean): number {
  const expected = integerOnly ? 'integer' : 'number';
  let num: number;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string' && value.trim().length > 0) {
    num = Number(value);
  } else {
    throw new SdkError('SDK_PARAMETER_INVALID', `Parameter "${key}" must be a valid ${expected}`);
  }

  if (!Number.isFinite(num) || (integerOnly && !Number.isInteger(num))) {
    throw new SdkError('SDK_PARAMETER_INVALID', `Parameter "${key}" must be a valid ${expected}`);
  }
  return num;
}

function castBoolean(key: string, value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (value === 'true' || value === '1') {
    return true;
  }
  if (value === 'false' || value === '0') {
    return false;
  }
  throw new SdkError('SDK_PARAMETER_INVALID', `Parameter "${key}" must be a valid boolean`);
}

function castStructured(key: string, value: unknown, expected: 'object' | 'array'): unknown {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new SdkError('SDK_PARAMETER_INVALID', `Parameter "${key}" must be valid JSON for ${expected}`);
    }
  }

  if (expected === 'array' && !Array.isArray(parsed)) {
    throw new SdkError('SDK_PARAMETER_INVALID', `Parameter "${key}" must be an array`);
  }
  if (expected === 'object' && !isPlainRecord(parsed)) {
    throw new SdkError('SDK_PARAMETER_INVALID', `Parameter "${key}" must be an object`);
  }
  return parsed;
}

function castParameterValue(key: string, value: unknown, schemaType: string): unknown {
  if (schemaType === 'number') {
    return castNumber(key, value, false);
  }
  if (schemaType === 'integer') {
    return castNumber(key, value, true);
  }
  if (schemaType === 'boolean') {
    return castBoolean(key, value);
  }
  if (schemaType === 'object' || schemaType === 'array') {
    return castStructured(key, value, schemaType);
  }
  return value;
}

/**
 * Casts `operation.parameters` according to the matching kind operation's
 * declared `input.properties` JSON Schema, leaving open kinds, undeclared
 * fields, `string` fields, and protected fields unchanged.
 *
 * A protected parameter arrives as the literal body of its
 * `{param}` … `{/param}` region. Casting it would change text the writer asked
 * to keep byte-for-byte, so it is passed through even when its schema names a
 * structured type.
 */
export function castOperationParameters<TOp extends DispatchOperation>(
  operation: TOp,
  kindsByName: ReadonlyMap<string, KindDeclaration>,
): TOp {
  const kindDecl = kindsByName.get(operation.kind);
  if (!kindDecl || kindDecl.operations === 'open') {
    return operation;
  }

  const opSchema = kindDecl.operations[operation.name];
  const properties = opSchema?.input?.properties;
  if (!isPlainRecord(properties)) {
    return operation;
  }

  const castParams: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(operation.parameters ?? {})) {
    const propSchema = properties[key];

    if (isPlainRecord(propSchema) && propSchema.protected === true) {
      castParams[key] = value;
      continue;
    }

    const schemaType = isPlainRecord(propSchema) && typeof propSchema.type === 'string'
      ? propSchema.type
      : undefined;
    castParams[key] = schemaType ? castParameterValue(key, value, schemaType) : value;
  }

  return {
    ...operation,
    parameters: castParams,
  };
}
