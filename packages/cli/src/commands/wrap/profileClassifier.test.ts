import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanUnit } from './astScanner.js';
import { applyProfiles, classifyOperation } from './profileClassifier.js';
import type { NormalizedInterfaceRepresentation, OperationSignature } from './types.js';

function scan(text: string): NormalizedInterfaceRepresentation {
  return scanUnit({ path: 'src/unit.ts', text, formatFamily: 'typescript' });
}

function operation(nir: NormalizedInterfaceRepresentation, name: string): OperationSignature {
  const found = nir.operations.find((entry) => entry.name === name);

  assert.ok(found !== undefined, `expected operation "${name}", saw ${nir.operations.map((entry) => entry.name).join(', ')}`);

  return found;
}

test('ordinary functions and service methods default to the direct profile', () => {
  const nir = applyProfiles(scan(`
export function add(a: number, b: number): number { return a + b; }
export class Service {
  list(filter: string): string[] { return []; }
}
`));

  for (const name of ['add', 'Service.list']) {
    const entry = operation(nir, name);

    assert.equal(entry.profile, 'D');
    assert.equal(entry.profileEvidence, 'default');
    assert.ok((entry.profileWitness ?? '').length > 0);
  }
});

test('an Express (req, res) pair classifies as the web profile', () => {
  const nir = applyProfiles(scan(`
export function createUser(req: Request, res: Response): void {}
`));

  const entry = operation(nir, 'createUser');

  assert.equal(entry.profile, 'W');
  assert.equal(entry.profileEvidence, 'express-contract');
});

test('an Express (req, res, next) pair classifies as the web profile', () => {
  const nir = applyProfiles(scan(`
export function middleware(req: Request, res: Response, next: NextFunction): void {}
`));

  const entry = operation(nir, 'middleware');

  assert.equal(entry.profile, 'W');
  assert.equal(entry.profileEvidence, 'express-contract');
});

test('a Fastify (request, reply) pair classifies as the web profile', () => {
  const nir = applyProfiles(scan(`
export function handler(request: FastifyRequest, reply: FastifyReply): Promise<void> { return reply.send(); }
`));

  const entry = operation(nir, 'handler');

  assert.equal(entry.profile, 'W');
  assert.equal(entry.profileEvidence, 'fastify-contract');
});

test('a single request-named argument does NOT trigger the web profile', () => {
  const nir = applyProfiles(scan(`
export function getUser(req: UserInput): User { return req.user; }
export function getOrder(request: OrderInput): Order { return request.order; }
`));

  for (const name of ['getUser', 'getOrder']) {
    const entry = operation(nir, name);

    assert.equal(entry.profile, 'D');
    assert.equal(entry.profileEvidence, 'default');
  }

  assert.equal(nir.diagnostics.length, 0);
});

test('explicit configuration forces the web profile', () => {
  const nir = applyProfiles(scan(`
export function handler(a: string): void {}
`), { operations: { handler: { profile: 'W' } } });

  const entry = operation(nir, 'handler');

  assert.equal(entry.profile, 'W');
  assert.equal(entry.profileEvidence, 'configured');
});

test('explicit configuration forces the lifecycle profile', () => {
  const nir = applyProfiles(scan(`
export function open(a: string): void {}
`), { operations: { open: { profile: 'L' } } });

  const entry = operation(nir, 'open');

  assert.equal(entry.profile, 'L');
  assert.equal(entry.profileEvidence, 'configured');
});

test('a declared setup hook selects the lifecycle profile', () => {
  const nir = applyProfiles(scan(`
export function acquire(limit: number): void {}
`), { setupHooks: ['acquire'] });

  const entry = operation(nir, 'acquire');

  assert.equal(entry.profile, 'L');
  assert.equal(entry.profileEvidence, 'setup-hook');
});

test('functions named init or start default to direct without configuration', () => {
  const nir = applyProfiles(scan(`
export function init(): void {}
export function start(config: string): void {}
`));

  for (const name of ['init', 'start']) {
    const entry = operation(nir, name);

    assert.equal(entry.profile, 'D');
    assert.equal(entry.profileEvidence, 'default');
  }
});

test('an init function configured as a setup hook becomes lifecycle guarded', () => {
  const nir = applyProfiles(scan(`
export function init(): void {}
`), { setupHooks: ['init'] });

  assert.equal(operation(nir, 'init').profile, 'L');
});

test('an ambiguous request/response shape reports a diagnostic and falls back to direct', () => {
  const nir = applyProfiles(scan(`
export function unclear(req: Request, res: Response, options: Options): void {}
`));

  const entry = operation(nir, 'unclear');

  assert.equal(entry.profile, 'D');
  assert.equal(entry.profileEvidence, 'default');
  assert.ok(nir.diagnostics.some((diagnostic) => diagnostic.code === 'WRAP_AMBIGUOUS_WEB_CONTRACT'));
});

test('configuration silences the ambiguity diagnostic for that operation', () => {
  const nir = applyProfiles(scan(`
export function unclear(req: Request, res: Response, options: Options): void {}
`), { operations: { unclear: { profile: 'W' } } });

  assert.equal(operation(nir, 'unclear').profile, 'W');
  assert.ok(!nir.diagnostics.some((diagnostic) => diagnostic.code === 'WRAP_AMBIGUOUS_WEB_CONTRACT'));
});

test('every operation receives exactly one profile and a witness', () => {
  const nir = applyProfiles(scan(`
export function a(x: string): void {}
export function b(req: Request, res: Response): void {}
export function c(request: FastifyRequest, reply: FastifyReply): void {}
`));

  assert.equal(nir.operations.length, 3);

  for (const entry of nir.operations) {
    assert.ok(entry.profile === 'D' || entry.profile === 'W' || entry.profile === 'L');
    assert.ok(entry.profileEvidence !== undefined);
    assert.ok((entry.profileWitness ?? '').length > 0);
  }
});

test('classification is deterministic and does not mutate the input record', () => {
  const base = scan('export function a(req: Request, res: Response): void {}\nexport function b(x: string): void {}\n');
  const snapshot = JSON.parse(JSON.stringify(base)) as NormalizedInterfaceRepresentation;

  const first = applyProfiles(base);
  const second = applyProfiles(base);

  assert.deepEqual(first, second);
  assert.deepEqual(base, snapshot, 'the input record is not mutated');
  assert.equal(base.operations[0]?.profile, undefined);
});

test('classifyOperation reports configuration evidence before structure', () => {
  const [createUser] = scan('export function createUser(req: Request, res: Response): void {}').operations;

  assert.ok(createUser !== undefined);
  assert.equal(classifyOperation(createUser, { operations: { createUser: { profile: 'D' } } }).profile, 'D');
  assert.equal(classifyOperation(createUser).profile, 'W');
});
