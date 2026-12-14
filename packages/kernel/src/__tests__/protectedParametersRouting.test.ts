/**
 * Protected parameters end to end: a kind marks a parameter in its operation
 * schema, the Router reads that mark at registration, the Parser enforces the
 * brace form, and the owner receives the literal body. Proven on a real booted
 * kernel through `syntax.route`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ExposedApiRegistryToken,
  type BrudKernel,
  type IExposedApiRegistry,
} from '../../index.js';
import {
  bootComposition,
  fixtureReports,
  resetFixtureReports,
  writeComposition,
} from './support/participantFixture.js';

const OPEN = { policyVersion: 2 };

/** A writer whose dispatch records every operation it receives. */
const ownerSource = (kinds: unknown): string => `const token = { id: 'acme.writer', description: 'writer', _brand: undefined };
const report = (globalThis.__eventsDeclarationFixture ??= {})[token.id] ??= { calls: [] };

export function createService() {
  return {
    token,
    tier: 'userland',
    dependencies: [],
    manifest: {
      requests: { capabilities: [] },
      exposures: [{ name: 'acme.writer.dispatch', version: 1, scope: 'any', policy: { policyVersion: 2 } }],
      kinds: ${JSON.stringify(kinds)},
      events: [],
    },
    factory: () => {
      const instance = {};
      Object.defineProperty(instance, 'provideExposure', {
        value: (name, major) => name === 'acme.writer.dispatch' && major === 1
          ? { projection: () => ({
              dispatch: async (operation) => {
                report.calls.push({ name: operation.name, parameters: operation.parameters });
                return { status: 'success', data: { received: operation.parameters } };
              },
            }) }
          : null,
        enumerable: false,
      });
      return instance;
    },
  };
}
`;

const KINDS = [{
  kind: 'doc',
  exposure: 'acme.writer.dispatch',
  description: 'Write documents',
  permission: OPEN,
  operations: {
    write: {
      input: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string', protected: true },
        },
        required: ['path', 'content'],
      },
    },
    echo: {
      input: { type: 'object', properties: { text: { type: 'string' } } },
    },
  },
}];

const OPEN_KINDS = [{
  kind: 'dyn',
  exposure: 'acme.writer.dispatch',
  permission: OPEN,
  operations: 'open',
}];

interface Routed {
  readonly status: string;
  readonly dispatched: number;
  readonly failed: number;
  readonly parseError?: { readonly code: string; readonly friendly: string; readonly line?: number };
  readonly operations: readonly { readonly status: string; readonly result?: { readonly data?: unknown } }[];
}

async function boot(t: Parameters<typeof writeComposition>[0], kinds: unknown = KINDS): Promise<BrudKernel> {
  resetFixtureReports();

  return bootComposition(await writeComposition(t, [{ token: 'acme.writer', source: ownerSource(kinds) }]));
}

function route(kernel: BrudKernel, text: string): Promise<Routed> {
  const registry = kernel.requestAccess<IExposedApiRegistry>(
    { callerId: 'acme.host', tier: 'core', options: {} },
    ExposedApiRegistryToken,
  );

  return kernel.runHostCall({ capabilities: [] }, async () => {
    const syntax = registry.resolve<{ route(text: string): Promise<Routed> }>('syntax.route');

    assert.notEqual(syntax, null);

    return (syntax as { route(text: string): Promise<Routed> }).route(text);
  }) as Promise<Routed>;
}

function brud(...calls: readonly string[]): string {
  return ['[BRUD]', ...calls, '[/BRUD]'].join('\n');
}

function calls(): readonly { name: string; parameters: Record<string, unknown> }[] {
  return (fixtureReports()['acme.writer']?.calls ?? []) as { name: string; parameters: Record<string, unknown> }[];
}

describe('Protected parameters through the Router', () => {
  it('dispatches the literal body of a declared protected region', async (t) => {
    const kernel = await boot(t);
    const routed = await route(kernel, brud(
      '[CALL doc write]',
      'path: a.md',
      '{content}',
      'line one',
      '',
      '  two: with a colon',
      '{/content}',
      '[END]',
    ));

    assert.equal(routed.status, 'success');
    assert.equal(routed.dispatched, 1);
    assert.deepEqual(calls(), [{
      name: 'write',
      parameters: { path: 'a.md', content: 'line one\n\n  two: with a colon' },
    }]);
  });

  it('refuses the one-line form for a declared protected parameter, before dispatch', async (t) => {
    const kernel = await boot(t);
    const routed = await route(kernel, brud(
      '[CALL doc write]',
      'path: a.md',
      'content: inline text',
      '[END]',
    ));

    assert.equal(routed.status, 'failed');
    assert.equal(routed.dispatched, 0);
    assert.equal(routed.operations.length, 0);
    assert.match(String(routed.parseError?.friendly), /requires the \{content\}/u);
    assert.deepEqual(calls(), []);
  });

  it('refuses a brace region for an unmarked parameter of the same operation', async (t) => {
    const kernel = await boot(t);
    const routed = await route(kernel, brud(
      '[CALL doc write]',
      '{path}',
      'a.md',
      '{/path}',
      '{content}',
      'body',
      '{/content}',
      '[END]',
    ));

    assert.equal(routed.status, 'failed');
    assert.equal(routed.dispatched, 0);
    assert.match(String(routed.parseError?.friendly), /parameter "path" is not declared protected/u);
    assert.deepEqual(calls(), []);
  });

  it('leaves a second operation of the same kind schema-agnostic', async (t) => {
    const kernel = await boot(t);
    const routed = await route(kernel, brud(
      '[CALL doc echo]',
      '{text}',
      'body',
      '{/text}',
      '[END]',
    ));

    assert.equal(routed.status, 'success');
    assert.deepEqual(calls(), [{ name: 'echo', parameters: { text: 'body' } }]);
  });

  it('leaves an open kind opaque, because it declares no schema', async (t) => {
    const kernel = await boot(t, OPEN_KINDS);
    const routed = await route(kernel, brud(
      '[CALL dyn anything]',
      '{text}',
      'body',
      '{/text}',
      '[END]',
    ));

    assert.equal(routed.status, 'success');
    assert.deepEqual(calls(), [{ name: 'anything', parameters: { text: 'body' } }]);
  });

  it('keeps the plain form for an unmarked parameter of a mixed operation', async (t) => {
    const kernel = await boot(t);
    const routed = await route(kernel, brud(
      '[CALL doc write]',
      'path: a.md',
      '{content}',
      'body',
      '{/content}',
      '[END]',
    ));

    assert.equal(routed.status, 'success');
    assert.equal(routed.dispatched, 1);
  });

  it('refuses a manifest that marks the whole input protected', async (t) => {
    await assert.rejects(
      boot(t, [{
        kind: 'doc',
        exposure: 'acme.writer.dispatch',
        permission: OPEN,
        operations: {
          write: { input: { type: 'object', protected: true, properties: { content: { type: 'string' } } } },
        },
      }]),
      /must not be marked protected/u,
    );
  });

  it('refuses a manifest with a non-boolean protected value', async (t) => {
    await assert.rejects(
      boot(t, [{
        kind: 'doc',
        exposure: 'acme.writer.dispatch',
        permission: OPEN,
        operations: {
          write: { input: { type: 'object', properties: { content: { type: 'string', protected: 'yes' } } } },
        },
      }]),
      /"protected" must be true or false/u,
    );
  });
});

describe('G5: a kind without any mark behaves as before', () => {
  it('accepts both forms for an operation whose schema marks nothing', async (t) => {
    const kernel = await boot(t, [{
      kind: 'doc',
      exposure: 'acme.writer.dispatch',
      permission: OPEN,
      operations: {
        write: { input: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } } } },
      },
    }]);

    const block = await route(kernel, brud('[CALL doc write]', '{content}', 'body', '{/content}', '[END]'));
    const inline = await route(kernel, brud('[CALL doc write]', 'content: body', '[END]'));

    assert.equal(block.status, 'success', 'G5: without a mark a brace region must stay opaque');
    assert.equal(inline.status, 'success', 'G5: without a mark a one-line value must stay accepted');
    assert.deepEqual(
      calls().map((call) => call.parameters.content),
      ['body', 'body'],
      'G5: both forms must deliver the same value',
    );
  });
});

describe('Protected parameters: no resolver leak', () => {
  it('keeps the route result free of schema text', async (t) => {
    const kernel = await boot(t);
    const routed = await route(kernel, brud(
      '[CALL doc write]',
      'path: a.md',
      '{content}',
      'secret-body',
      '{/content}',
      '[END]',
    ));
    const text = JSON.stringify(routed);

    assert.equal(text.includes('protected'), false, `the outcome leaks the schema marker: ${text}`);
    assert.equal(text.includes('secret-body'), true, 'the owner result should carry the body it received');
  });
});
