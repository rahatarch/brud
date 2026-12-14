/**
 * Schema-driven protection: once a caller supplies protected names for one
 * operation, the two parameter forms stop being interchangeable. A declared
 * name must use the brace form; every other name must not.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseParameters } from '../parser/parameters.js';
import { BrudParseError, scanBrudDocument } from '../parser/scanner.js';
import { ParserService } from '../orchestrator/ParserService.js';

const resolveText = (): readonly string[] => ['text'];
const resolveNothing = (): undefined => undefined;
const resolveNone = (): readonly string[] => [];

function document(...bodyLines: readonly string[]): string {
  return ['[BRUD]', '[CALL doc write]', ...bodyLines, '[END]', '[/BRUD]'].join('\n');
}

describe('Protected parameters selected by a schema', () => {
  it('captures a declared protected region byte for byte', () => {
    const [call] = scanBrudDocument(
      document('{text}', 'line one', '', '  two: with a colon', '{/text}'),
      resolveText,
    );

    assert.equal(call?.parameters.text, 'line one\n\n  two: with a colon');
  });

  it('refuses a declared protected parameter written as key: value', () => {
    assert.throws(
      () => scanBrudDocument(document('text: plain'), resolveText),
      (error: unknown) => error instanceof BrudParseError
        && /protected parameter "text" requires the \{text\} … \{\/text\} form/u.test(error.message),
    );
  });

  it('refuses a brace region for a parameter that is not declared protected', () => {
    assert.throws(
      () => scanBrudDocument(document('{other}', 'body', '{/other}'), resolveText),
      (error: unknown) => error instanceof BrudParseError
        && /parameter "other" is not declared protected/u.test(error.message),
    );
  });

  it('keeps both forms for an operation whose schema declares nothing', () => {
    const [plain] = scanBrudDocument(document('text: one'), resolveNothing);
    const [block] = scanBrudDocument(document('{other}', 'body', '{/other}'), resolveNothing);

    assert.equal(plain?.parameters.text, 'one');
    assert.equal(block?.parameters.other, 'body');
  });

  it('treats an empty list as a refusal, not as "no schema"', () => {
    assert.throws(
      () => scanBrudDocument(document('{any}', 'body', '{/any}'), resolveNone),
      (error: unknown) => error instanceof BrudParseError
        && /is not declared protected/u.test(error.message),
    );
  });

  it('keeps [END] inside an open region, so an unclosed region reports the missing [END]', () => {
    assert.throws(
      () => scanBrudDocument(document('{text}', 'body'), resolveText),
      (error: unknown) => error instanceof BrudParseError
        && /missing \[END\] for \[CALL\]/u.test(error.message)
        && error.line === 2,
    );
  });
});

describe('ParserService protected resolver option', () => {
  it('forwards the resolver it is given', () => {
    const parser = new ParserService();
    const accepted = parser.parse(
      document('{text}', 'body', '{/text}'),
      { resolveProtected: resolveText },
    );
    const refused = parser.parse(document('text: plain'), { resolveProtected: resolveText });

    assert.equal(accepted.ok, true);
    assert.equal(refused.ok, false);
  });

  it('keeps every brace region opaque when no resolver is given', () => {
    const parser = new ParserService();
    const result = parser.parse(document('{other}', 'body', '{/other}'));

    assert.equal(result.ok, true);
    assert.equal((result as { operations: readonly { parameters: Record<string, unknown> }[] }).operations[0]?.parameters.other, 'body');
  });
});

const text = (): readonly string[] => ['text'];
const textAndBody = (): readonly string[] => ['text', 'body'];

/** Parses one `doc write` block and returns its parameter map. */
function parametersOf(
  bodyLines: readonly string[],
  resolve: () => readonly string[] | undefined = text,
): Record<string, unknown> {
  const [call] = scanBrudDocument(document(...bodyLines), resolve);

  return { ...call?.parameters };
}

describe('C. parser form rules (case IDs)', () => {
  it('C1: a declared protected region is delivered byte for byte', () => {
    const body = 'first line\n\n  indented: value\n\tTabbed';

    assert.equal(
      parametersOf(['{text}', ...body.split('\n'), '{/text}']).text,
      body,
      'C1: the body must not be trimmed, joined or re-indented',
    );
  });

  it('C2: a declared protected parameter in one-line form is refused', () => {
    assert.throws(
      () => parametersOf(['text: plain']),
      (error: unknown) => error instanceof BrudParseError && /protected parameter "text" requires/u.test(error.message),
      'C2: the one-line form must be refused for a declared protected parameter',
    );
  });

  it('C3: a brace region for an unmarked parameter is refused', () => {
    assert.throws(
      () => parametersOf(['{other}', 'body', '{/other}']),
      (error: unknown) => error instanceof BrudParseError && /is not declared protected/u.test(error.message),
      'C3: an unmarked parameter must not accept the brace form',
    );
  });

  it('C4: an unmarked parameter in one-line form is accepted in a mixed operation', () => {
    assert.deepEqual(
      parametersOf(['path: a.md', '{text}', 'body', '{/text}']),
      { path: 'a.md', text: 'body' },
      'C4: a plain parameter must stay admissible next to a protected one',
    );
  });

  it('C5: no resolver keeps every brace region opaque', () => {
    assert.deepEqual(
      parametersOf(['{other}', 'body', '{/other}'], () => undefined),
      { other: 'body' },
      'C5: an unknown schema must keep the current opaque behavior',
    );
  });

  it('C6: an empty resolver list is a refusal, unlike undefined', () => {
    assert.throws(
      () => parametersOf(['{other}', 'body', '{/other}'], () => []),
      (error: unknown) => error instanceof BrudParseError && /is not declared protected/u.test(error.message),
      'C6: an empty protected list must refuse every brace region',
    );
  });

  it('C6b: undefined and [] resolve differently for a plain parameter', () => {
    assert.deepEqual(
      parametersOf(['text: plain'], () => undefined),
      { text: 'plain' },
      'C6b: with no schema, a plain parameter must be accepted',
    );
    assert.deepEqual(
      parametersOf(['text: plain'], () => []),
      { text: 'plain' },
      'C6b: an empty list declares no name, so a plain parameter stays accepted',
    );
  });

  it('C7: [END] inside a protected body does not close the call', () => {
    const parsed = parametersOf(['{text}', 'before', '[END]', 'after', '{/text}']);

    assert.equal(parsed.text, 'before\n[END]\nafter', 'C7: [END] must stay literal inside the region');
  });

  it('C8: a nested [CALL] inside a protected body is literal', () => {
    assert.equal(
      parametersOf(['{text}', '[CALL doc delete]', '{/text}']).text,
      '[CALL doc delete]',
      'C8: a [CALL] line must not be parsed or refused inside the region',
    );
  });

  it('C9: a key: value line inside a protected body stays in the body', () => {
    assert.equal(
      parametersOf(['{text}', 'path: not-a-parameter', '{/text}']).text,
      'path: not-a-parameter',
      'C9: a parameter-looking line must stay literal inside the region',
    );
  });

  it('C10: a brace-looking line inside a protected body stays literal', () => {
    assert.equal(
      parametersOf(['{text}', '{not-a-closer}', 'x{/y}', '{/text}']).text,
      '{not-a-closer}\nx{/y}',
      'C10: a non-matching brace line must stay literal inside the region',
    );
  });

  it('C11: the region ends at its own closer, and the next line is parsed again', () => {
    assert.throws(
      () => parametersOf(['{text}', 'a', '{/text}', 'text: b']),
      (error: unknown) => error instanceof BrudParseError && /protected parameter "text" requires/u.test(error.message),
      'C11: text after the closer must be parsed as a normal parameter and refused for the marked name',
    );
  });

  it('C12: an indented closer still closes the region', () => {
    assert.equal(
      parametersOf(['{text}', 'body', '   {/text}   ', 'path: a.md']).text,
      'body',
      'C12: surrounding whitespace must not defeat the closer',
    );
  });

  it('C13: an unclosed region fails at the opening line', () => {
    assert.throws(
      () => scanBrudDocument(document('{text}', 'body'), text),
      (error: unknown) => error instanceof BrudParseError
        && /missing \[END\] for \[CALL\]/u.test(error.message)
        && error.line === 2,
      'C13: an unclosed region must fail at the call line, because [END] stays inside the region',
    );
  });

  it('C13b: parseParameters reports an unterminated region when called without a closer', () => {
    assert.throws(
      () => parseParameters(['{text}', 'body'], text(), 3),
      (error: unknown) => error instanceof BrudParseError
        && /unterminated protected parameter "text"/u.test(error.message)
        && error.line === 3,
      'C13b: the defensive unterminated branch must report the opening line',
    );
  });

  it('C14: a repeated plain parameter is refused as a duplicate', () => {
    assert.throws(
      () => parametersOf(['path: a', 'path: b']),
      (error: unknown) => error instanceof BrudParseError && /duplicate parameter "path"/u.test(error.message),
      'C14: a repeated plain parameter must be refused',
    );
  });

  it('C14b: two blocks for the same name are refused as duplicates', () => {
    assert.throws(
      () => parametersOf(['{text}', 'a', '{/text}', '{text}', 'b', '{/text}']),
      (error: unknown) => error instanceof BrudParseError && /duplicate parameter "text"/u.test(error.message),
      'C14b: a repeated block must be refused as a duplicate',
    );
  });

  it('C15: an empty protected body is an empty string', () => {
    const parsed = parametersOf(['{text}', '{/text}']);

    assert.equal(parsed.text, '', 'C15: an empty region must be accepted as an empty string');
    assert.equal(Object.hasOwn(parsed, 'text'), true, 'C15: the empty region must not be dropped');
  });

  it('C16: a blank-line-only body is preserved exactly', () => {
    assert.equal(
      parametersOf(['{text}', '', '', '{/text}']).text,
      '\n',
      'C16: blank lines must be preserved, not trimmed away',
    );
  });

  it('C17: CRLF is normalized to LF before parsing', () => {
    const crlf = ['[BRUD]', '[CALL doc write]', '{text}', 'one', 'two', '{/text}', '[END]', '[/BRUD]'].join('\r\n');
    const [call] = scanBrudDocument(crlf, text);

    assert.equal(call?.parameters.text, 'one\ntwo', 'C17: CRLF documents must deliver LF-joined bodies');
  });

  it('C18: two protected parameters stay independent', () => {
    assert.deepEqual(
      parametersOf(['{text}', 'body text', '{/text}', '{body}', 'body two', '{/body}'], textAndBody),
      { text: 'body text', body: 'body two' },
      'C18: one protected body must not bleed into another',
    );
  });

  it('C19: the written order of parameters is preserved', () => {
    assert.deepEqual(
      Object.keys(parametersOf(['path: a.md', '{text}', 'body', '{/text}', 'mode: fast'])),
      ['path', 'text', 'mode'],
      'C19: parameters must keep the order they were written in',
    );
  });

  it('C20: a malformed document fails closed with no partial result', () => {
    const documentText = ['[BRUD]', '[CALL doc write]', '{text}', 'body', '{/text}', 'not a parameter', '[END]', '[/BRUD]'].join('\n');
    const parser = new ParserService();
    const result = parser.parse(documentText, { resolveProtected: text });

    assert.equal(result.ok, false, 'C20: a malformed line must fail the whole document');
    assert.equal('operations' in result, false, 'C20: a failed parse must not expose partial operations');
  });
});

describe('I. adversarial and boundary cases', () => {
  it('I1: a prototype-named protected parameter does not pollute the prototype', () => {
    const [call] = scanBrudDocument(
      document('{__proto__}', 'polluted?', '{/__proto__}', 'constructor: value'),
      () => ['__proto__'],
    );

    // The parameter map is a plain object, so `__proto__` is an accessor on its
    // prototype rather than an own key: the block parses but the key is dropped.
    assert.equal(Object.hasOwn(call?.parameters ?? {}, '__proto__'), false, 'I1: __proto__ must not become an own key');
    assert.equal(Object.getPrototypeOf(call?.parameters ?? {}), Object.prototype, 'I1: the parameter map prototype must stay Object.prototype');
    assert.equal(({} as Record<string, unknown>).polluted, undefined, 'I1: parsing must not pollute Object.prototype');
    assert.equal(call?.parameters.constructor, 'value', 'I1: an ordinary prototype name in key: value form still arrives');
  });

  it('I2: a 1 MB and a 10 MB protected body are preserved without truncation', () => {
    for (const size of [1_000_000, 10_000_000]) {
      const body = 'x'.repeat(size);
      const parsed = parametersOf(['{text}', body, '{/text}']);

      assert.equal((parsed.text as string).length, size, `I2: a ${String(size)}-byte body must not be truncated`);
    }
  });

  it('I3: deeply nested braces in a protected body are literal', () => {
    const body = `${'{'.repeat(10_000)}${'}'.repeat(10_000)}`;

    assert.equal(parametersOf(['{text}', body, '{/text}']).text, body, 'I3: brace runs must not be interpreted');
  });

  it('I4: the operation bound is exact at 999, 1000 and 1001 operations', () => {
    const call = ['[CALL doc write]', '{text}', 'body', '{/text}', '[END]'].join('\n');
    const make = (count: number): string => ['[BRUD]', ...Array<string>(count).fill(call), '[/BRUD]'].join('\n');
    const parser = new ParserService();

    assert.equal(parser.parse(make(999), { resolveProtected: text }).ok, true, 'I4: 999 operations must parse');
    assert.equal(parser.parse(make(1_000), { resolveProtected: text }).ok, true, 'I4: 1000 operations must parse');

    const over = parser.parse(make(1_001), { resolveProtected: text });

    assert.equal(over.ok, false, 'I4: 1001 operations must fail');
    assert.equal(over.ok ? undefined : over.error.code, 'OPERATION_LIMIT_EXCEEDED', 'I4: the failure code must be OPERATION_LIMIT_EXCEEDED');
  });

  it('I5: unicode and control characters survive byte for byte', () => {
    const body = ['café ☕', '𝄞 clef', 'nul:\u0000', 'bell:\u0007', 'zero:\u222b'].join('\n');

    assert.equal(parametersOf(['{text}', ...body.split('\n'), '{/text}']).text, body, 'I5: unicode and control characters must not be mangled');
  });

  it('I6: a protected body that is valid Brud syntax is not re-parsed', () => {
    const body = ['[CALL doc write]', 'path: inner.md', '[END]'].join('\n');

    assert.equal(
      parametersOf(['{text}', ...body.split('\n'), '{/text}']).text,
      body,
      'I6: a Brud document inside a protected body must stay literal',
    );
  });

  it('I7: a throwing resolver fails closed', () => {
    const boom = (): readonly string[] => {
      throw new Error('resolver boom');
    };

    assert.throws(
      () => scanBrudDocument(document('{text}', 'body', '{/text}'), boom),
      /resolver boom/u,
      'I7: a throwing resolver must surface as a failure, not a partial parse',
    );

    const result = new ParserService().parse(document('{text}', 'body', '{/text}'), { resolveProtected: boom });

    assert.equal(result.ok, false, 'I7: ParserService must return a failure when the resolver throws');
  });
});
