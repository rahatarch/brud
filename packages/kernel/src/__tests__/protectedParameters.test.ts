/**
 * The `protected` annotation: reading it, and refusing the shapes that name no
 * parameter. The reader is the only place the kernel gives the annotation a
 * meaning; the JSON Schema validator keeps treating it as inert.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ParticipantManifestError,
  admitParticipantManifest,
} from '../../index.js';
import {
  inspectProtectedAnnotation,
  readProtectedParameterNames,
} from '../contracts/protectedParameters.js';
import { compileJsonSchema } from '../validation/jsonSchema/index.js';

/** A manifest whose `doc.wrap` operation carries `input`. */
function manifestWith(input: unknown): unknown {
  return {
    exposures: [{
      name: 'acme.doc.dispatch',
      version: 1,
      scope: 'any',
      policy: { policyVersion: 2 },
    }],
    kinds: [{
      kind: 'doc',
      exposure: 'acme.doc.dispatch',
      permission: { policyVersion: 2 },
      operations: {
        wrap: { input },
      },
    }],
  };
}

describe('readProtectedParameterNames', () => {
  it('returns undefined when the schema is absent, not an object, or has no properties', () => {
    assert.equal(readProtectedParameterNames(undefined), undefined);
    assert.equal(readProtectedParameterNames(null), undefined);
    assert.equal(readProtectedParameterNames('object'), undefined);
    assert.equal(readProtectedParameterNames([]), undefined);
    assert.equal(readProtectedParameterNames({}), undefined);
    assert.equal(readProtectedParameterNames({ type: 'object' }), undefined);
    assert.equal(readProtectedParameterNames({ properties: [] }), undefined);
    assert.equal(readProtectedParameterNames({ properties: null }), undefined);
    assert.equal(readProtectedParameterNames({ properties: {} }), undefined);
  });

  it('reads one marked top-level property', () => {
    assert.deepEqual(
      readProtectedParameterNames({
        type: 'object',
        properties: { content: { type: 'string', protected: true } },
      }),
      ['content'],
    );
  });

  it('reads every marked property in declaration order and freezes the list', () => {
    const names = readProtectedParameterNames({
      type: 'object',
      properties: {
        body: { type: 'string', protected: true },
        path: { type: 'string' },
        patch: { type: 'string', protected: true },
        note: { type: 'string', protected: false },
      },
    });

    assert.deepEqual(names, ['body', 'patch']);
    assert.equal(Object.isFrozen(names), true);
  });

  it('ignores a protected mark that names no parameter', () => {
    assert.equal(
      readProtectedParameterNames({
        type: 'object',
        properties: {
          tags: { type: 'array', items: { type: 'string', protected: true } },
          choice: { oneOf: [{ type: 'string', protected: true }] },
          nested: { type: 'object', properties: { inner: { type: 'string', protected: true } } },
        },
      }),
      undefined,
    );
  });

  it('treats only an exact boolean true as a mark', () => {
    assert.equal(
      readProtectedParameterNames({
        properties: {
          a: { protected: 'true' },
          b: { protected: 1 },
          c: { protected: null },
        },
      }),
      undefined,
    );
  });
});

describe('inspectProtectedAnnotation', () => {
  it('accepts a schema that marks a parameter or marks nothing', () => {
    assert.equal(inspectProtectedAnnotation(undefined), null);
    assert.equal(inspectProtectedAnnotation({ type: 'object' }), null);
    assert.equal(
      inspectProtectedAnnotation({
        type: 'object',
        properties: { content: { type: 'string', protected: true } },
      }),
      null,
    );
    assert.equal(
      inspectProtectedAnnotation({ type: 'object', protected: false }),
      null,
    );
  });

  it('refuses a root-level protected true', () => {
    assert.deepEqual(
      inspectProtectedAnnotation({ type: 'object', protected: true, properties: { a: { type: 'string' } } }),
      { code: 'PROTECTED_ROOT', path: '' },
    );
  });

  it('refuses a non-boolean protected anywhere, with its path', () => {
    assert.deepEqual(
      inspectProtectedAnnotation({ properties: { content: { protected: 'yes' } } }),
      { code: 'PROTECTED_NOT_BOOLEAN', path: '/properties/content' },
    );
    assert.deepEqual(
      inspectProtectedAnnotation({ properties: { tags: { items: { protected: 1 } } } }),
      { code: 'PROTECTED_NOT_BOOLEAN', path: '/properties/tags/items' },
    );
    assert.deepEqual(
      inspectProtectedAnnotation({ oneOf: [{ protected: null }] }),
      { code: 'PROTECTED_NOT_BOOLEAN', path: '/oneOf/0' },
    );
  });

  it('refuses a schema too large to inspect', () => {
    let deep: Record<string, unknown> = { type: 'string' };

    for (let index = 0; index < 40; index += 1) {
      deep = { properties: { nested: deep } };
    }

    assert.equal(inspectProtectedAnnotation(deep)?.code, 'PROTECTED_SCHEMA_TOO_LARGE');
  });
});

describe('manifest admission of the protected annotation', () => {
  it('admits a schema that marks one parameter, and the reader sees it', () => {
    const input = {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string', protected: true },
      },
      required: ['path', 'content'],
    };

    const admitted = admitParticipantManifest('acme.doc', manifestWith(input));
    const operations = admitted.kinds[0]?.operations;

    assert.notEqual(operations, 'open');
    assert.deepEqual(
      readProtectedParameterNames((operations as Record<string, { input?: unknown }>).wrap?.input),
      ['content'],
    );
  });

  it('refuses a root-level protected true', () => {
    assert.throws(
      () => admitParticipantManifest('acme.doc', manifestWith({
        type: 'object',
        protected: true,
        properties: { content: { type: 'string', protected: true } },
      })),
      (error: unknown) => error instanceof ParticipantManifestError
        && error.code === 'PARTICIPANT_MANIFEST_INVALID'
        && /must not be marked protected/u.test(error.message),
    );
  });

  it('refuses a non-boolean protected value', () => {
    assert.throws(
      () => admitParticipantManifest('acme.doc', manifestWith({
        type: 'object',
        properties: { content: { type: 'string', protected: 'yes' } },
      })),
      (error: unknown) => error instanceof ParticipantManifestError
        && /"protected" must be true or false/u.test(error.message),
    );
  });
});

/** A schema whose deepest value sits exactly at the walk's depth boundary. */
function deepSchema(levels: number): Record<string, unknown> {
  let node: Record<string, unknown> = { type: 'string' };

  for (let index = 0; index < levels; index += 1) {
    node = { properties: { nested: node } };
  }

  return node;
}

/** A flat schema with `count` properties; the admission walk sees `2 + count` nodes. */
function wideSchema(count: number): Record<string, unknown> {
  const properties: Record<string, unknown> = {};

  for (let index = 0; index < count; index += 1) {
    properties[`p${String(index)}`] = true;
  }

  return { properties };
}

const admitted = (input: unknown): ReturnType<typeof admitParticipantManifest> =>
  admitParticipantManifest('acme.doc', manifestWith(input));

const refusedWith = (input: unknown, pattern: RegExp): boolean => {
  try {
    admitted(input);
    return false;
  } catch (error: unknown) {
    return error instanceof ParticipantManifestError && pattern.test(error.message);
  }
};

describe('A. reader edge cases', () => {
  it('A1: input undefined returns undefined', () => {
    assert.equal(readProtectedParameterNames(undefined), undefined, 'A1: undefined input must return undefined');
  });

  it('A2: a schema without properties returns undefined', () => {
    assert.equal(readProtectedParameterNames({ type: 'object' }), undefined, 'A2: a schema without properties must return undefined');
  });

  it('A3: empty properties returns undefined', () => {
    assert.equal(readProtectedParameterNames({ properties: {} }), undefined, 'A3: empty properties must return undefined, not an empty list');
  });

  it('A4: one marked property returns its name', () => {
    assert.deepEqual(
      readProtectedParameterNames({ properties: { content: { type: 'string', protected: true } } }),
      ['content'],
      'A4: one marked property must yield exactly that name',
    );
  });

  it('A5: many marked properties keep declaration order', () => {
    const names = readProtectedParameterNames({
      properties: {
        zeta: { protected: true },
        alpha: { protected: true },
        beta: { protected: true },
      },
    });

    assert.deepEqual(names, ['zeta', 'alpha', 'beta'], 'A5: marks must keep declaration order, not alphabetical order');
  });

  it('A6: protected false alone marks nothing', () => {
    assert.equal(
      readProtectedParameterNames({ properties: { content: { protected: false } } }),
      undefined,
      'A6: protected false must not be reported as protected',
    );
  });

  it('A7: true, false and absent mix yields only the true names', () => {
    assert.deepEqual(
      readProtectedParameterNames({
        properties: {
          a: { protected: true },
          b: { protected: false },
          c: { type: 'string' },
        },
      }),
      ['a'],
      'A7: false and absent properties must not be included',
    );
  });

  it('A8: a mark in nested properties is not promoted', () => {
    assert.equal(
      readProtectedParameterNames({ properties: { outer: { properties: { inner: { protected: true } } } } }),
      undefined,
      'A8: a nested property name must not appear in the top-level list',
    );
  });

  it('A9: marks in items, oneOf, anyOf and allOf are not collected', () => {
    assert.equal(
      readProtectedParameterNames({
        properties: {
          items: { items: { protected: true } },
          one: { oneOf: [{ protected: true }] },
          any: { anyOf: [{ protected: true }] },
          all: { allOf: [{ protected: true }] },
        },
      }),
      undefined,
      'A9: subschema marks must not be collected as parameter names',
    );
  });

  it('A10: non-object properties is safe', () => {
    for (const properties of [[], 'string', 3, true, null]) {
      assert.equal(
        readProtectedParameterNames({ properties }),
        undefined,
        `A10: properties ${JSON.stringify(properties)} must not throw`,
      );
    }
  });

  it('A11: a mark next to other keywords is still collected', () => {
    assert.deepEqual(
      readProtectedParameterNames({
        properties: { content: { type: 'string', description: 'long text', minLength: 1, protected: true } },
      }),
      ['content'],
      'A11: extra keywords must not hide the mark',
    );
  });

  it('A12: prototype-named properties are collected without pollution', () => {
    const properties = JSON.parse('{"toString":{"protected":true},"__proto__":{"protected":true},"constructor":{"protected":true}}') as Record<string, unknown>;
    const names = readProtectedParameterNames({ properties });

    assert.deepEqual(names, ['toString', '__proto__', 'constructor'], 'A12: prototype-named properties must be reported in order');
    assert.equal({}.polluted, undefined, 'A12: the read must not pollute Object.prototype');
  });

  it('A13: a very wide schema returns every marked name', () => {
    const properties: Record<string, unknown> = {};

    for (let index = 0; index < 2_000; index += 1) {
      properties[`p${String(index)}`] = { protected: true };
    }

    const names = readProtectedParameterNames({ properties });

    assert.equal(names?.length, 2_000, 'A13: every marked name must be returned for a wide schema');
    assert.equal(names?.[0], 'p0', 'A13: the first marked name must be the first declared');
    assert.equal(names?.[1_999], 'p1999', 'A13: the last marked name must be the last declared');
  });
});

describe('B. admission edge cases', () => {
  it('B1: root-level protected true is refused', () => {
    assert.equal(
      refusedWith({ type: 'object', protected: true, properties: {} }, /must not be marked protected/u),
      true,
      'B1: a root-level mark must be refused at admission',
    );
  });

  it('B2: root-level protected false is admitted', () => {
    assert.doesNotThrow(
      () => admitted({ type: 'object', protected: false, properties: {} }),
      'B2: an inert root-level false must not be refused',
    );
  });

  it('B3: a non-boolean protected value is refused wherever it appears', () => {
    const marks: unknown[] = ['yes', 1, null, {}, []];

    for (const mark of marks) {
      assert.equal(
        refusedWith({ properties: { content: { protected: mark } } }, /must be true or false/u),
        true,
        `B3: protected ${JSON.stringify(mark)} must be refused`,
      );
      assert.equal(
        refusedWith({ items: { protected: mark } }, /must be true or false/u),
        true,
        `B3: a nested protected ${JSON.stringify(mark)} must be refused too`,
      );
    }
  });

  it('B4: a schema beyond the node bound is refused', () => {
    assert.equal(
      refusedWith(wideSchema(1_500), /too large to admit/u),
      true,
      'B4: a schema with more than 1000 walk nodes must be refused',
    );
  });

  it('B5: a schema deeper than the bound is refused', () => {
    assert.equal(
      refusedWith(deepSchema(17), /too large to admit/u),
      true,
      'B5: a schema deeper than 32 levels must be refused',
    );
  });

  it('B6: a cyclic schema fails without hanging', () => {
    const schema: Record<string, unknown> = { type: 'object', properties: {} };

    (schema.properties as Record<string, unknown>).self = schema;

    const started = performance.now();

    assert.throws(
      () => admitted(schema),
      'B6: a cyclic schema must fail, not loop forever',
    );
    assert.ok(performance.now() - started < 5_000, 'B6: the refusal must return promptly');
  });

  it('B7: the depth boundary sits between 31 and 33 levels of nesting', () => {
    assert.doesNotThrow(
      () => admitted(deepSchema(15)),
      'B7: 31 levels of nesting must be admitted',
    );
    assert.equal(
      refusedWith(deepSchema(16), /too large to admit/u),
      true,
      'B7: 33 levels of nesting must be refused',
    );
  });

  it('B8: the node boundary sits at 1000', () => {
    assert.doesNotThrow(
      () => admitted(wideSchema(998)),
      'B8: exactly 1000 walk nodes must be admitted',
    );
    assert.equal(
      refusedWith(wideSchema(999), /too large to admit/u),
      true,
      'B8: 1001 walk nodes must be refused',
    );
  });

  it('B9: a manifest with no protected annotation admits cleanly', () => {
    assert.doesNotThrow(
      () => admitted({
        type: 'object',
        properties: { path: { type: 'string' }, count: { type: 'integer' } },
        required: ['path'],
      }),
      'B9: a schema without the annotation must admit as before',
    );
  });

  it('B10: the JSON Schema compiler still accepts protected as inert', () => {
    const root = compileJsonSchema({ type: 'object', protected: true, properties: { content: { type: 'string', protected: true } } });
    const nested = compileJsonSchema({ type: 'object', properties: { content: { type: 'string', protected: true } } });

    assert.equal(root.ok, true, 'B10: the compiler must still accept a root-level protected annotation');
    assert.equal(nested.ok, true, 'B10: the compiler must still accept a property-level protected annotation');

    if (nested.ok) {
      assert.deepEqual(
        nested.schema.validate({ content: 'anything' }),
        { valid: true },
        'B10: the annotation must not constrain the value',
      );
    }
  });
});
