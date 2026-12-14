import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { admitParticipantManifest, readProtectedParameterNames } from '@brud/kernel';
import { defineParticipant } from '../src/participant/index.js';

const manifestOf = (extra: Record<string, unknown>) => defineParticipant({ id: 'acme.rich', create: () => ({}), ...extra })().manifest;

describe('defineParticipant declares events, interception and kinds', () => {
  it('carries each declaration into the manifest the kernel admits', () => {
    const manifest = manifestOf({
      exposes: { 'acme.greet': { handle: () => ({}) }, 'acme.kind': { handle: () => ({}) } },
      events: [{ name: 'acme.changed', version: 1, scope: 'runtime' }],
      interceptions: [{ target: 'acme.other', version: 1, stages: ['input', 'output'] }],
      interceptionPoints: [{ exposure: 'acme.greet', version: 1, admit: ['acme.auditor'] }],
      kinds: [{ kind: 'note', exposure: 'acme.kind', version: 1, operations: { add: { permission: { capabilities: ['notes:write'] } } } }],
    });
    const admitted = admitParticipantManifest('acme.rich', manifest);

    assert.deepEqual(admitted.events.map((event) => event.name), ['acme.changed']);
    assert.deepEqual(admitted.interceptions.map((entry) => entry.target), ['acme.other']);
    assert.deepEqual(admitted.interceptionPoints[0]?.admit, ['acme.auditor']);
    assert.deepEqual(admitted.kinds.map((kind) => kind.kind), ['note']);
  });

  it('E5: keeps a protected mark on a kind operation through defineParticipant', () => {
    const definition = defineParticipant({
      id: 'acme.protected',
      create: () => ({}),
      exposes: { 'acme.kind': { handle: () => ({}) } },
      kinds: [{
        kind: 'doc',
        exposure: 'acme.kind',
        operations: {
          write: {
            input: {
              type: 'object',
              properties: { content: { type: 'string', protected: true } },
            },
          },
        },
      }],
    })();

    assert.match(JSON.stringify(definition.manifest), /"protected":true/u, 'E5: defineParticipant must not strip the protected mark');
  });

  it('E6: the assembled manifest admits the mark and the reader sees it', () => {
    const manifest = manifestOf({
      exposes: { 'acme.kind': { handle: () => ({}) } },
      kinds: [{
        kind: 'doc',
        exposure: 'acme.kind',
        permission: { policyVersion: 2 },
        operations: {
          write: {
            input: {
              type: 'object',
              properties: { path: { type: 'string' }, content: { type: 'string', protected: true } },
            },
          },
        },
      }],
    });
    const admittedKind = admitParticipantManifest('acme.rich', manifest).kinds[0];

    assert.notEqual(admittedKind?.operations, 'open', 'E6: the kind must declare its operations');

    const operations = admittedKind?.operations as Record<string, { input?: unknown }>;

    assert.deepEqual(
      readProtectedParameterNames(operations.write?.input),
      ['content'],
      'E6: the mark must survive manifest assembly and admission',
    );
  });

  it('leaves them out when none is declared', () => {
    const manifest = manifestOf({});

    assert.deepEqual(manifest.events, []);
    assert.equal('interceptions' in manifest, false);
    assert.equal('kinds' in manifest, false);
  });
});
