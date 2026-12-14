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
