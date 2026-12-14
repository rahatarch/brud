/**
 * The Router's protected-name map: what it builds at registration, what it
 * resolves per (kind, operation), and how a route request behaves around it.
 *
 * The Router runs with the real ParserService and a real dispatch contract. The
 * only simulated piece is the owner resolver, which is the seam the service
 * declares for the access broker.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ParserService } from '../../services/Parser/orchestrator/ParserService.js';
import { RouterService } from '../../services/Router/orchestrator/RouterService.js';
import {
  RouterDisposedError,
  RouterRegistrationClosedError,
} from '../../services/Router/contracts/errors.js';
import type {
  BrudDispatchCaller,
  BrudRouteRegistration,
  BrudRouteResult,
} from '../../services/Router/contracts/types.js';

const CALLER: BrudDispatchCaller = {
  identity: 'test.host',
  callerClass: 'host',
  official: true,
  capabilities: new Set<string>(),
  origin: 'host',
};

const OPEN = { policyVersion: 2 };

const input = (properties: Record<string, unknown>): Record<string, unknown> =>
  ({ type: 'object', properties });

interface Harness {
  readonly router: RouterService;
  readonly seen: { kind: string; operation: string; parameters: Record<string, unknown> }[];
}

function harness(): Harness {
  const seen: Harness['seen'] = [];
  const parser = new ParserService();
  const router = new RouterService({
    resolveOwner: (exposure: string) => ({
      dispatch: async (operation) => {
        seen.push({ kind: operation.kind, operation: operation.name, parameters: { ...operation.parameters } });

        return { status: 'success', data: { received: operation.parameters } };
      },
    }),
    getParser: () => parser,
  });

  return { router, seen };
}

function register(router: RouterService, registration: BrudRouteRegistration): void {
  router.register(registration);
}

function brud(...lines: readonly string[]): string {
  return ['[BRUD]', ...lines, '[/BRUD]'].join('\n');
}

function route(router: RouterService, text: string): Promise<BrudRouteResult> {
  return router.route(text, {}, CALLER);
}

/** One marked operation and one unmarked operation under the same kind. */
function mixedKind(): BrudRouteRegistration {
  return {
    kind: 'doc',
    exposure: 'acme.doc',
    permission: OPEN,
    operations: {
      write: {
        input: input({ path: { type: 'string' }, content: { type: 'string', protected: true } }),
      },
      echo: {
        input: input({ text: { type: 'string' } }),
      },
      bare: { description: 'No input schema' },
    },
  };
}

describe('D. Router protected-name map', () => {
  it('D1: registration makes the marked operation accept the block form', async () => {
    const { router, seen } = harness();

    register(router, mixedKind());

    const result = await route(router, brud('[CALL doc write]', '{content}', 'body', '{/content}', '[END]'));

    assert.equal(result.status, 'success', 'D1: a marked operation must route after registration');
    assert.equal(seen[0]?.parameters.content, 'body', 'D1: the owner must receive the literal body');
  });

  it('D2: one marked and one unmarked operation of the same kind stay independent', async () => {
    const { router } = harness();

    register(router, mixedKind());

    const marked = await route(router, brud('[CALL doc write]', 'path: a.md', 'content: inline', '[END]'));
    const unmarked = await route(router, brud('[CALL doc echo]', '{text}', 'body', '{/text}', '[END]'));

    assert.equal(marked.status, 'failed', 'D2: the marked operation must refuse the one-line form');
    assert.match(String(marked.parseError?.friendly), /protected parameter "content"/u, 'D2: the refusal must name the marked parameter');
    assert.equal(unmarked.status, 'success', 'D2: the unmarked operation must keep accepting the block form');
    assert.equal(unmarked.dispatched, 1, 'D2: the unmarked operation must still dispatch');
  });

  it('D3: two kinds with the same operation name do not share marks', async () => {
    const { router } = harness();

    register(router, {
      kind: 'doc',
      exposure: 'acme.doc',
      permission: OPEN,
      operations: { write: { input: input({ content: { type: 'string', protected: true } }) } },
    });
    register(router, {
      kind: 'note',
      exposure: 'acme.note',
      permission: OPEN,
      operations: { write: { input: input({ content: { type: 'string' } }) } },
    });

    const marked = await route(router, brud('[CALL doc write]', 'content: inline', '[END]'));
    const plain = await route(router, brud('[CALL note write]', '{content}', 'body', '{/content}', '[END]'));

    assert.equal(marked.status, 'failed', 'D3: the marked kind must refuse the one-line form');
    assert.equal(plain.status, 'success', 'D3: the unmarked kind must accept the block form for the same name');
  });

  it('D4: an open kind resolves no protected names', async () => {
    const { router, seen } = harness();

    register(router, { kind: 'dyn', exposure: 'acme.doc', permission: OPEN, operations: 'open' });

    const result = await route(router, brud('[CALL dyn anything]', '{text}', 'body', '{/text}', '[END]'));

    assert.equal(result.status, 'success', 'D4: an open kind must route a brace region');
    assert.deepEqual(seen[0]?.parameters, { text: 'body' }, 'D4: an open kind must deliver the region as the value');
  });

  it('D5: an operation without an input schema resolves no protected names', async () => {
    const { router, seen } = harness();

    register(router, mixedKind());

    const result = await route(router, brud('[CALL doc bare]', '{text}', 'body', '{/text}', '[END]'));

    assert.equal(result.status, 'success', 'D5: a schema-less operation must accept the block form');
    assert.deepEqual(seen[0]?.parameters, { text: 'body' }, 'D5: the region must arrive as a literal string');
  });

  it('D6: the resolver is bound to the routed operation, not the document', async () => {
    const { router, seen } = harness();

    register(router, {
      kind: 'doc',
      exposure: 'acme.doc',
      permission: OPEN,
      operations: { write: { input: input({ content: { type: 'string', protected: true } }) } },
    });
    register(router, {
      kind: 'note',
      exposure: 'acme.note',
      permission: OPEN,
      operations: { write: { input: input({ content: { type: 'string' } }) } },
    });

    const twoCalls = brud(
      '[CALL doc write]',
      '{content}',
      'doc body',
      '{/content}',
      '[END]',
      '[CALL note write]',
      '{content}',
      'note body',
      '{/content}',
      '[END]',
    );
    const result = await route(router, twoCalls);

    assert.equal(result.parseError, undefined, 'D6: each call must be parsed with its own kind schema');
    assert.deepEqual(result.operations.map((outcome) => outcome.status), ['success', 'success'], 'D6: both calls must route');
    assert.deepEqual(seen.map((entry) => entry.parameters.content), ['doc body', 'note body'], 'D6: each call must carry its own body');
  });

  it('D7: an undeclared operation is reported, not thrown', async () => {
    const { router } = harness();

    register(router, mixedKind());

    const result = await route(router, brud('[CALL doc nope]', 'path: a.md', '[END]'));

    assert.equal(result.operations[0]?.status, 'operation_not_declared', 'D7: an undeclared operation must be reported');
    assert.equal(result.dispatched, 0, 'D7: an undeclared operation must not dispatch');
  });

  it('D8: an unknown kind is reported, not thrown', async () => {
    const { router } = harness();

    register(router, mixedKind());

    const result = await route(router, brud('[CALL ghost write]', '{content}', 'body', '{/content}', '[END]'));

    assert.equal(result.operations[0]?.status, 'kind_not_registered', 'D8: an unknown kind must be reported');
    assert.equal(result.dispatched, 0, 'D8: an unknown kind must not dispatch');
  });

  it('D9: an Option B refusal reports dispatched zero', async () => {
    const { router, seen } = harness();

    register(router, mixedKind());

    const blockForUnmarked = await route(router, brud('[CALL doc write]', '{path}', 'a.md', '{/path}', '{content}', 'body', '{/content}', '[END]'));
    const inlineForMarked = await route(router, brud('[CALL doc write]', 'path: a.md', 'content: body', '[END]'));

    assert.equal(blockForUnmarked.dispatched, 0, 'D9: a block for an unmarked parameter must not dispatch');
    assert.equal(inlineForMarked.dispatched, 0, 'D9: the one-line form for a marked parameter must not dispatch');
    assert.deepEqual(seen, [], 'D9: neither refusal may reach the owner');
  });

  it('D10: parsing runs before the kind check, so a parse failure hides the routing verdict', async () => {
    const { router } = harness();

    register(router, mixedKind());

    const result = await route(router, brud(
      '[CALL ghost write]',
      'path: a.md',
      '[END]',
      '[CALL doc write]',
      'content: inline',
      '[END]',
    ));

    assert.equal(result.status, 'failed', 'D10: the document must fail');
    assert.notEqual(result.parseError, undefined, 'D10: the failure must be a parse error, because parse runs first');
    assert.equal(result.operations.length, 0, 'D10: no routing outcome may be produced when parsing fails');
  });

  it('D11: concurrent routes for different kinds do not cross-talk', async () => {
    const { router, seen } = harness();

    register(router, {
      kind: 'doc',
      exposure: 'acme.doc',
      permission: OPEN,
      operations: { write: { input: input({ content: { type: 'string', protected: true } }) } },
    });
    register(router, {
      kind: 'note',
      exposure: 'acme.note',
      permission: OPEN,
      operations: { write: { input: input({ content: { type: 'string' } }) } },
    });

    const [docRoute, noteRoute] = await Promise.all([
      route(router, brud('[CALL doc write]', '{content}', 'doc body', '{/content}', '[END]')),
      route(router, brud('[CALL note write]', '{content}', 'note body', '{/content}', '[END]')),
    ]);

    assert.equal(docRoute.status, 'success', 'D11: the marked kind must accept its own block');
    assert.equal(noteRoute.status, 'success', 'D11: the unmarked kind must accept its own block');
    assert.deepEqual(
      seen.map((entry) => entry.parameters.content).sort(),
      ['doc body', 'note body'],
      'D11: each route must deliver its own body',
    );
  });

  it('D12: registration after the window closes is refused', () => {
    const { router } = harness();

    register(router, mixedKind());
    router.closeRegistration();

    assert.throws(
      () => register(router, { kind: 'later', exposure: 'acme.doc', permission: OPEN, operations: { ping: {} } }),
      RouterRegistrationClosedError,
      'D12: a late registration must be refused',
    );
  });

  it('D12b: registration and routing after disposal are refused', async () => {
    const { router } = harness();

    register(router, mixedKind());
    await router.dispose();

    assert.throws(
      () => register(router, { kind: 'later', exposure: 'acme.doc', permission: OPEN, operations: { ping: {} } }),
      RouterDisposedError,
      'D12b: registration after disposal must be refused',
    );

    const result = await route(router, brud('[CALL doc echo]', 'text: a', '[END]'));

    assert.equal(result.status, 'failed', 'D12b: routing after disposal must fail');
    assert.equal(result.dispatched, 0, 'D12b: a disposed router must not dispatch');
  });
});
