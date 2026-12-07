import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanUnit } from './astScanner.js';
import { sanitizeDoc } from './sanitize.js';
import type { BindingParameter, NormalizedInterfaceRepresentation, OperationSignature } from './types.js';

function scan(text: string, path = 'src/unit.ts'): NormalizedInterfaceRepresentation {
  return scanUnit({ path, text, formatFamily: 'typescript' });
}

function operation(nir: NormalizedInterfaceRepresentation, name: string): OperationSignature {
  const found = nir.operations.find((entry) => entry.name === name);

  assert.ok(found !== undefined, `expected operation "${name}", saw ${nir.operations.map((entry) => entry.name).join(', ')}`);

  return found;
}

function binding(signature: OperationSignature, identifier: string): BindingParameter {
  const found = signature.bindings.find((entry) => entry.identifier === identifier);

  assert.ok(found !== undefined, `expected binding "${identifier}"`);

  return found;
}

test('discovers exported functions, arrow functions and class methods', () => {
  const nir = scan(`
export function declared(a: string): string { return a; }
export const arrow = (b: number): number => b;
export const expression = function (c: boolean): boolean { return c; }
export class Account {
  balance(currency: string): number { return 0; }
  private hidden(): void {}
  static make(): void {}
}
`);

  assert.deepEqual(nir.operations.map((entry) => entry.name), ['Account.balance', 'arrow', 'declared', 'expression']);
  assert.equal(operation(nir, 'declared').returnType.text, 'string');
  assert.equal(operation(nir, 'arrow').bindings[0]?.type.text, 'number');
  assert.equal(operation(nir, 'expression').bindings[0]?.identifier, 'c');
});

test('preserves required, optional, defaulted and variadic bindings', () => {
  const nir = scan(`
export function f(required: string, optional?: number, defaulted = 3, ...rest: boolean[]): void {}
`);
  const signature = operation(nir, 'f');

  assert.deepEqual(signature.bindings.map((entry) => [entry.identifier, entry.presence]), [
    ['required', 'required'],
    ['optional', 'optional'],
    ['defaulted', 'defaulted'],
    ['rest', 'variadic'],
  ]);
  assert.deepEqual(binding(signature, 'defaulted').defaultValue, { text: '3', kind: 'literal' });
});

test('maps primitive, object and array types to JSON Schema', () => {
  const nir = scan(`
export interface Address { street: string; zip?: string; }
export function f(
  s: string,
  n: number,
  b: boolean,
  addr: Address,
  list: string[],
  inline: { count: number; label: string },
): void {}
`);
  const signature = operation(nir, 'f');

  assert.deepEqual(binding(signature, 's').schema, { type: 'string' });
  assert.deepEqual(binding(signature, 'n').schema, { type: 'number' });
  assert.deepEqual(binding(signature, 'b').schema, { type: 'boolean' });
  assert.deepEqual(binding(signature, 'addr').schema, {
    type: 'object',
    properties: { street: { type: 'string' }, zip: { type: 'string' } },
    required: ['street'],
  });
  assert.deepEqual(binding(signature, 'list').schema, { type: 'array', items: { type: 'string' } });
  assert.deepEqual(binding(signature, 'inline').schema, {
    type: 'object',
    properties: { count: { type: 'number' }, label: { type: 'string' } },
    required: ['count', 'label'],
  });
});

test('maps a local literal union to an enum and a local alias to its shape', () => {
  const nir = scan(`
type Id = string | number;
export function f(mode: 'a' | 'b', id: Id): void {}
`);
  const signature = operation(nir, 'f');

  assert.deepEqual(binding(signature, 'mode').schema, { enum: ['a', 'b'] });
  assert.deepEqual(binding(signature, 'id').schema, { anyOf: [{ type: 'string' }, { type: 'number' }] });
});

test('maps unresolved imported types to a permissive opaque object schema', () => {
  const nir = scan(`
import type { User, Invoice } from './contracts';
export function f(user: User, invoice: Invoice): void {}
`);
  const signature = operation(nir, 'f');

  for (const name of ['user', 'invoice']) {
    const param = binding(signature, name);

    assert.equal(param.type.resolution, 'opaque');
    assert.deepEqual(param.schema, { type: 'object', additionalProperties: true });
  }

  assert.equal(signature.inputSchema?.properties?.user !== undefined, true);
});

test('unifies compatible overloads into one operation and keeps the implementation signature', () => {
  const nir = scan(`
export function read(a: string): void;
export function read(a: string, b: number): void;
export function read(a: string, b?: number): void {}
`);

  assert.deepEqual(nir.operations.map((entry) => entry.name), ['read']);
  assert.equal(nir.operations.length, 1);
  assert.deepEqual(operation(nir, 'read').bindings.map((entry) => entry.identifier), ['a', 'b']);
  assert.equal(binding(operation(nir, 'read'), 'b').presence, 'optional');
});

test('skips conflicting overloads without inventing a schema', () => {
  const nir = scan(`
export function ambiguous(a: string): void;
export function ambiguous(a: number, b: number): void;
`);

  assert.equal(nir.operations.length, 0);
  assert.ok(nir.diagnostics.some((entry) => entry.code === 'WRAP_OVERLOAD_UNREPRESENTABLE'));
  assert.ok(nir.skipped.some((entry) => entry.name === 'ambiguous' && entry.reason === 'WRAP_OVERLOAD_UNREPRESENTABLE'));
});

test('excludes underscore-prefixed and @internal / @private symbols with a ledger entry', () => {
  const nir = scan(`
export function _private(a: string): void {}
/** @internal */
export function internalOnly(a: string): void {}
/** @private */
export function privateOnly(a: string): void {}
export function visible(a: string): void {}
`);

  assert.deepEqual(nir.operations.map((entry) => entry.name), ['visible']);
  const excluded = nir.skipped.filter((entry) => entry.reason === 'WRAP_INTERNAL_SYMBOL').map((entry) => entry.name).sort();

  assert.deepEqual(excluded, ['_private', 'internalOnly', 'privateOnly']);
});

test('reports dynamic export patterns as unsupported instead of guessing', () => {
  const nir = scan(`
const key = 'computed';
module.exports = { [key]: function () {}, ...rest };
Object.assign(exports, { extra: () => 1 });
`);

  const codes = nir.diagnostics.map((entry) => entry.code);

  assert.ok(codes.includes('WRAP_UNSUPPORTED_DYNAMIC_EXPORT'));
  assert.equal(nir.operations.length, 0, 'no operation should be fabricated from a dynamic export');
});

test('discovers CommonJS exports, including object-literal methods and shorthand', () => {
  const nir = scan(`
function local(value: string): string { return value; }
module.exports = {
  alpha(a: number) { return a; },
  beta: (b: string) => b,
  local,
};
exports.gamma = function (c: boolean) { return c; };
`);

  assert.deepEqual(nir.operations.map((entry) => entry.name), ['alpha', 'beta', 'gamma', 'local']);
});

test('discovers named export lists and default exports', () => {
  const nir = scan(`
const helper = (value: number): number => value;
function named(a: string): void {}
export { helper as renamed, named };
export default function main(b: boolean): void {}
`);

  assert.ok(nir.operations.some((entry) => entry.name === 'renamed'));
  assert.ok(nir.operations.some((entry) => entry.name === 'named'));
  assert.ok(nir.operations.some((entry) => entry.name === 'default'));
});

test('records cross-unit re-exports instead of following them', () => {
  const nir = scan(`
export * from './other';
export { thing as alias } from './contracts';
`);

  const crossUnit = nir.skipped.filter((entry) => entry.reason === 'WRAP_CROSS_UNIT_EXPORT').map((entry) => entry.name);

  assert.ok(crossUnit.includes('*'));
  assert.ok(crossUnit.includes('alias'));
});

test('extracts and sanitizes JSDoc descriptions', () => {
  const nir = scan(`
/**
 * Adds numbers \u202Ereversed\u200B text\u0007.
 */
export function add(a: number): number { return a; }
`);

  const documentation = operation(nir, 'add').documentation;

  assert.ok(documentation !== undefined);
  assert.equal(documentation.source, 'host-documentation');
  assert.equal(documentation.text, 'Adds numbers reversed text.');
  assert.ok(!documentation.text.includes('\u202E'));
  assert.ok(!documentation.text.includes('\u200B'));
  assert.ok(!documentation.text.includes('\u0007'));
});

test('sanitizeDoc strips bidi, zero-width and control characters and bounds length', () => {
  const dirty = `hello\u202E\u200B\u0000 world\u009F`;
  const clean = sanitizeDoc(dirty);

  assert.equal(clean, 'hello world');
  assert.equal(sanitizeDoc('x'.repeat(5000)).length, 2000);
});

test('an unparseable unit is recorded, never partially ingested', () => {
  const nir = scan('export function broken(a: string { return a; }');

  assert.equal(nir.parseStatus, 'unparseable');
  assert.equal(nir.operations.length, 0);
  assert.equal(nir.diagnostics[0]?.code, 'WRAP_INVALID_SYNTAX');
});

test('the fingerprint is derived from the parser version, not a fixed phase label', () => {
  const nir = scan('export const a = (): void => {};');

  assert.match(nir.generation.compilerFingerprint, /^brud-wrap\/typescript-\d+\.\d+\.\d+$/u);
  assert.equal(nir.generation.frontend, 'typescript-ast');
  assert.equal(nir.generation.nirVersion, '1');
});

test('the scan is deterministic for unchanged input', () => {
  const text = 'export function b(x: string): void {}\nexport function a(y: number): void {}\n';
  const first = scan(text);
  const second = scan(text);

  assert.deepEqual(first, second);
  assert.deepEqual(first.operations.map((entry) => entry.name), ['a', 'b']);
});
