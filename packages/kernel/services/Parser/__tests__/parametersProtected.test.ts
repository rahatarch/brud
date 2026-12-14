/**
 * Schema-driven protection: once a caller supplies protected names for one
 * operation, the two parameter forms stop being interchangeable. A declared
 * name must use the brace form; every other name must not.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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
