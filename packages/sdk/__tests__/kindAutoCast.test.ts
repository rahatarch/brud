import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ExposedApiRegistryToken, type KindDeclaration } from '@brud/kernel';
import { SdkError } from '../src/core/errors.js';
import { castOperationParameters } from '../src/participant/castParameters.js';
import { bootTestKernel } from '../src/testing/index.js';

const SDK = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'participant', 'index.js')).href;

const KINDS: readonly KindDeclaration[] = [
  {
    kind: 'item',
    exposure: 'test.kind',
    operations: {
      create: {
        input: {
          type: 'object',
          properties: {
            price: { type: 'number' },
            count: { type: 'integer' },
            active: { type: 'boolean' },
            enabled: { type: 'boolean' },
            archived: { type: 'boolean' },
            hidden: { type: 'boolean' },
            meta: { type: 'object' },
            tags: { type: 'array' },
            label: { type: 'string' },
          },
        },
      },
      write: {
        input: {
          type: 'object',
          properties: {
            content: { type: 'object', protected: true },
            plain: { type: 'object' },
          },
        },
      },
      ping: { description: 'No input schema' },
    },
  },
  {
    kind: 'dyn',
    exposure: 'test.kind',
    operations: 'open',
    permission: { policyVersion: 2 },
  },
];

const kindsByName = new Map(KINDS.map((k) => [k.kind, k]));

describe('defineParticipant schema parameter auto-casting', () => {
  it('casts number, integer, boolean (true/false/1/0), object, and array from strings', () => {
    const cast = castOperationParameters(
      {
        kind: 'item',
        name: 'create',
        parameters: {
          price: '19.95',
          count: '3',
          active: 'true',
          enabled: '1',
          archived: 'false',
          hidden: '0',
          meta: '{"tier":"pro"}',
          tags: '["a","b"]',
          label: '123',
        },
      },
      kindsByName,
    );

    assert.deepEqual(cast.parameters, {
      price: 19.95,
      count: 3,
      active: true,
      enabled: true,
      archived: false,
      hidden: false,
      meta: { tier: 'pro' },
      tags: ['a', 'b'],
      label: '123',
    });
  });

  it('passes through already-typed values and undeclared parameters unchanged', () => {
    const cast = castOperationParameters(
      {
        kind: 'item',
        name: 'create',
        parameters: {
          count: 7,
          active: false,
          meta: { ok: true },
          tags: [1, 2],
          extra: '42',
        },
      },
      kindsByName,
    );

    assert.deepEqual(cast.parameters, {
      count: 7,
      active: false,
      meta: { ok: true },
      tags: [1, 2],
      extra: '42',
    });
  });

  it('throws descriptive SdkError when casting fails', () => {
    assert.throws(
      () => castOperationParameters({ kind: 'item', name: 'create', parameters: { price: 'nan' } }, kindsByName),
      (err: unknown) => err instanceof SdkError && err.code === 'SDK_PARAMETER_INVALID' && /price/.test(err.message),
    );
    assert.throws(
      () => castOperationParameters({ kind: 'item', name: 'create', parameters: { count: '1.5' } }, kindsByName),
      (err: unknown) => err instanceof SdkError && err.code === 'SDK_PARAMETER_INVALID' && /integer/.test(err.message),
    );
    assert.throws(
      () => castOperationParameters({ kind: 'item', name: 'create', parameters: { active: 'maybe' } }, kindsByName),
      (err: unknown) => err instanceof SdkError && err.code === 'SDK_PARAMETER_INVALID' && /boolean/.test(err.message),
    );
    assert.throws(
      () => castOperationParameters({ kind: 'item', name: 'create', parameters: { meta: '[1,2]' } }, kindsByName),
      (err: unknown) => err instanceof SdkError && err.code === 'SDK_PARAMETER_INVALID' && /object/.test(err.message),
    );
    assert.throws(
      () => castOperationParameters({ kind: 'item', name: 'create', parameters: { tags: '{bad json' } }, kindsByName),
      (err: unknown) => err instanceof SdkError && err.code === 'SDK_PARAMETER_INVALID' && /tags/.test(err.message),
    );
  });

  it('leaves a protected parameter as the literal string it received', () => {
    const cast = castOperationParameters(
      {
        kind: 'item',
        name: 'write',
        parameters: { content: '{"tier":"pro"}', plain: '{"tier":"pro"}' },
      },
      kindsByName,
    );

    assert.equal(cast.parameters.content, '{"tier":"pro"}');
    assert.deepEqual(cast.parameters.plain, { tier: 'pro' });
  });

  it('E1: a protected string is passed through unchanged', () => {
    const cast = castOperationParameters(
      { kind: 'item', name: 'write', parameters: { content: 'plain text' } },
      kindsByName,
    );

    assert.equal(cast.parameters.content, 'plain text', 'E1: a protected value must not be cast or trimmed');
  });

  it('E2: a protected JSON-looking string is not parsed', () => {
    const cast = castOperationParameters(
      { kind: 'item', name: 'write', parameters: { content: '{"a":1}' } },
      kindsByName,
    );

    assert.equal(cast.parameters.content, '{"a":1}', 'E2: JSON-looking protected text must stay a string');
  });

  it('E3: a protected value typed object stays a string, by design', () => {
    const cast = castOperationParameters(
      { kind: 'item', name: 'write', parameters: { content: '{"tier":"pro"}' } },
      kindsByName,
    );

    assert.equal(typeof cast.parameters.content, 'string', 'E3: a protected body must arrive as the literal string, whatever its schema type');
    assert.equal(cast.parameters.content, '{"tier":"pro"}', 'E3: the literal text must be unchanged');
  });

  it('E4: an unmarked parameter keeps the existing cast', () => {
    const cast = castOperationParameters(
      { kind: 'item', name: 'write', parameters: { plain: '{"tier":"pro"}' } },
      kindsByName,
    );

    assert.deepEqual(cast.parameters.plain, { tier: 'pro' }, 'E4: an unmarked object parameter must still be parsed');
  });

  it('passes through open kinds and operations without schemas unchanged', () => {
    const openOp = castOperationParameters(
      { kind: 'dyn', name: 'anything', parameters: { count: '42', flag: 'true' } },
      kindsByName,
    );
    const noSchemaOp = castOperationParameters(
      { kind: 'item', name: 'ping', parameters: { count: '42', flag: 'true' } },
      kindsByName,
    );

    assert.deepEqual(openOp.parameters, { count: '42', flag: 'true' });
    assert.deepEqual(noSchemaOp.parameters, { count: '42', flag: 'true' });
  });

  it('auto-casts parameters end-to-end when dispatched through defineParticipant on a real kernel', async (t) => {
    const source = `import { defineParticipant } from ${JSON.stringify(SDK)};
export const createService = defineParticipant({
  id: 'sdk.autocast',
  exposes: {
    'sdk.item': {
      scope: 'any',
      policy: { policyVersion: 2 },
      handle: () => ({
        dispatch(op) {
          return { status: 'success', data: op.parameters };
        },
      }),
    },
  },
  kinds: [
    {
      kind: 'item',
      exposure: 'sdk.item',
      permission: { policyVersion: 2 },
      operations: {
        create: {
          input: {
            type: 'object',
            properties: {
              price: { type: 'number' },
              count: { type: 'integer' },
              active: { type: 'boolean' },
              meta: { type: 'object' },
              tags: { type: 'array' },
              label: { type: 'string' },
            },
          },
        },
      },
    },
  ],
  create: () => ({}),
});
`;
    const kernel = await bootTestKernel(t, [{ source }]);
    const routed = await kernel.runHostCall({ capabilities: [] }, async () => {
      const registry = kernel.requestAccess(
        { callerId: 'test.host', tier: 'userland', options: {} },
        ExposedApiRegistryToken,
      );
      const syntax = registry.resolve<{ route(text: string): Promise<{ operations: Array<{ result?: { data?: unknown } }> }> }>('syntax.route');
      assert.ok(syntax, 'syntax.route@1 should resolve');
      return syntax.route(
        '[BRUD]\n[CALL item create]\nprice: 19.95\ncount: 3\nactive: 1\nmeta: {"tier":"pro"}\ntags: ["a","b"]\nlabel: hello\n[END]\n[/BRUD]',
      );
    });

    assert.deepEqual(routed.operations[0]?.result?.data, {
      price: 19.95,
      count: 3,
      active: true,
      meta: { tier: 'pro' },
      tags: ['a', 'b'],
      label: 'hello',
    });
  });
});
