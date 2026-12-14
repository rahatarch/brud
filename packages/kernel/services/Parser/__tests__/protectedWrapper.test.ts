import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BrudParseError, scanBrudDocument } from '../parser/scanner.js';

const resolveText = (): readonly string[] => ['text'];

function document(...bodyLines: readonly string[]): string {
  return ['[BRUD]', '[CALL doc write]', ...bodyLines, '[END]', '[/BRUD]'].join('\n');
}

describe('Protected body wrapper close (region-aware)', () => {
  it('parses a protected body containing [/BRUD] and closes at the real close', () => {
    const raw = [
      '[BRUD]',
      '[CALL doc write]',
      '{text}',
      'line one',
      '[/BRUD]',
      'line two',
      '{/text}',
      '[END]',
      '[/BRUD]',
    ].join('\n');

    const [call] = scanBrudDocument(raw, resolveText);

    assert.equal(call?.parameters.text, 'line one\n[/BRUD]\nline two');
  });

  it('keeps [END], [CALL], key: value and braces literal inside a protected body', () => {
    const raw = [
      '[BRUD]',
      '[CALL doc write]',
      '{text}',
      'before',
      '[END]',
      '[CALL doc delete]',
      'path: not-a-parameter',
      '{not-a-closer}',
      'x{/y}',
      '{/text}',
      '[END]',
      '[/BRUD]',
    ].join('\n');

    const [call] = scanBrudDocument(raw, resolveText);

    assert.equal(
      call?.parameters.text,
      'before\n[END]\n[CALL doc delete]\npath: not-a-parameter\n{not-a-closer}\nx{/y}',
    );
  });

  it('treats a valid-looking [CALL ...] line inside an open region as content', () => {
    const raw = [
      '[BRUD]',
      '[CALL doc write]',
      '{text}',
      '[CALL foo bar]',
      '{/text}',
      '[END]',
      '[/BRUD]',
    ].join('\n');

    const [call] = scanBrudDocument(raw, resolveText);

    assert.equal(call?.parameters.text, '[CALL foo bar]');
  });

  it('fails closed when [/BRUD] appears inside a call with no open region', () => {
    const raw = ['[BRUD]', '[CALL doc write]', 'path: a.md', '[/BRUD]'].join('\n');

    assert.throws(
      () => scanBrudDocument(raw, resolveText),
      (error: unknown) => error instanceof BrudParseError && /missing \[END\] for \[CALL\]/u.test(error.message),
    );
  });

  it('fails closed when a protected region is never closed', () => {
    const raw = ['[BRUD]', '[CALL doc write]', '{text}', 'body', '[/BRUD]'].join('\n');

    assert.throws(
      () => scanBrudDocument(raw, resolveText),
      (error: unknown) => error instanceof BrudParseError && /missing \[END\] for \[CALL\]/u.test(error.message),
    );
  });

  it('keeps brace regions opaque when the resolver returns undefined', () => {
    const raw = [
      '[BRUD]',
      '[CALL doc write]',
      '{other}',
      'line one',
      '[/BRUD]',
      'line two',
      '{/other}',
      '[END]',
      '[/BRUD]',
    ].join('\n');

    const [call] = scanBrudDocument(raw, () => undefined);

    assert.equal(call?.parameters.other, 'line one\n[/BRUD]\nline two');
  });

  it('treats [/BRUD] with no opening [BRUD] as a missing wrapper', () => {
    const raw = 'prose only\n[/BRUD]';

    assert.throws(
      () => scanBrudDocument(raw, resolveText),
      (error: unknown) => error instanceof BrudParseError && /missing \[BRUD\] wrapper/u.test(error.message),
    );
  });

  it('ignores trailing prose after the intended close', () => {
    const raw = [
      '[BRUD]',
      '[CALL doc write]',
      '{text}',
      'body',
      '{/text}',
      '[END]',
      '[/BRUD]',
      'trailing chatter with [/BRUD] inside',
    ].join('\n');

    const [call] = scanBrudDocument(raw, resolveText);

    assert.equal(call?.parameters.text, 'body');
  });
});
