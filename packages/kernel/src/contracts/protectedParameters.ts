/**
 * Reader for the `protected` parameter annotation.
 *
 * Brud syntax has two parameter forms: one-line `key: value`, and the brace
 * region `{param}` … `{/param}` whose body is kept literally. A kind operation
 * marks which of its parameters accept the brace form by setting
 * `protected: true` on that parameter's schema, inside
 * `operations[<name>].input.properties`.
 *
 * The JSON Schema validator treats `protected` as an inert annotation. This
 * module is the only place that gives it meaning, and it reads it from data the
 * kernel already admits, so neither the validator nor the participant depends
 * on it.
 */

/** Why a declared `protected` annotation cannot be admitted. */
export type ProtectedAnnotationProblem =
  | {
      /** The whole `input` is marked protected, which names no parameter. */
      readonly code: 'PROTECTED_ROOT';
      /** JSON Pointer into the input schema; empty at the root. */
      readonly path: string;
    }
  | {
      /** A `protected` value is present but is not a boolean. */
      readonly code: 'PROTECTED_NOT_BOOLEAN';
      readonly path: string;
    }
  | {
      /** The schema is larger than admission walks. */
      readonly code: 'PROTECTED_SCHEMA_TOO_LARGE';
      readonly path: string;
    };

/** Deepest schema nesting admission inspects. */
const MAX_ANNOTATION_DEPTH = 32;

/** Most schema nodes admission inspects. */
const MAX_ANNOTATION_NODES = 1_000;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Reads the protected parameter names of one operation input schema.
 *
 * Only top-level entries of `input.properties` count: a parameter name is one
 * key of that object, so a `protected` mark on `items`, `oneOf`,
 * `additionalProperties` or a nested `properties` names no parameter.
 *
 * @param input - The operation's `input` schema, or anything else.
 * @returns The marked names in declaration order, or `undefined` when the
 * input marks none. `undefined` is the scanner's "schema unknown, every brace
 * region is opaque" signal, so a schema that does not opt in keeps the
 * pre-annotation behavior.
 */
export function readProtectedParameterNames(input: unknown): readonly string[] | undefined {
  if (!isPlainRecord(input)) {
    return undefined;
  }

  const properties = input.properties;

  if (!isPlainRecord(properties)) {
    return undefined;
  }

  const names: string[] = [];

  for (const [name, schema] of Object.entries(properties)) {
    if (isPlainRecord(schema) && schema.protected === true) {
      names.push(name);
    }
  }

  return names.length === 0 ? undefined : Object.freeze(names);
}

/**
 * Checks a declared operation input for annotations that cannot be admitted.
 *
 * Admission refuses two shapes rather than ignoring them: a root-level
 * `protected: true`, which would name no parameter, and a `protected` value
 * that is not a boolean, which is a typo the participant would never see fail.
 *
 * @param input - The operation's `input` schema, or anything else.
 * @returns The first problem found, or `null` when the annotation is usable.
 */
export function inspectProtectedAnnotation(input: unknown): ProtectedAnnotationProblem | null {
  if (!isPlainRecord(input)) {
    return null;
  }

  const stack: { readonly value: unknown; readonly path: string; readonly depth: number }[] = [
    { value: input, path: '', depth: 0 },
  ];

  let nodes = 0;

  while (stack.length > 0) {
    const frame = stack.pop() as { readonly value: unknown; readonly path: string; readonly depth: number };
    const { value, path, depth } = frame;

    nodes += 1;

    if (nodes > MAX_ANNOTATION_NODES || depth > MAX_ANNOTATION_DEPTH) {
      return { code: 'PROTECTED_SCHEMA_TOO_LARGE', path };
    }

    if (isPlainRecord(value)) {
      if (Object.prototype.hasOwnProperty.call(value, 'protected')) {
        const mark = value.protected;

        if (typeof mark !== 'boolean') {
          return { code: 'PROTECTED_NOT_BOOLEAN', path };
        }

        if (path === '' && mark) {
          return { code: 'PROTECTED_ROOT', path };
        }
      }

      for (const [key, child] of Object.entries(value)) {
        stack.push({ value: child, path: `${path}/${key}`, depth: depth + 1 });
      }

      continue;
    }

    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        stack.push({ value: value[index], path: `${path}/${String(index)}`, depth: depth + 1 });
      }
    }
  }

  return null;
}
