import {
  isValidBrudKind,
  type BrudOperationKind,
} from '../../../src/contracts/brudOperation.js';
import type { ProtectedParameterResolver } from '../contracts/types.js';
import { parseParameters } from './parameters.js';
import { BRACE_PATTERN, BrudParseError, CALL_PATTERN } from './syntax.js';

export { BRUD_PARSE_ERROR, BrudParseError } from './syntax.js';

/** One `[CALL …]` … `[END]` block with its kind, name and parsed parameters. */
export interface ScannedCall {
  /** Operation kind declared by the header. */
  readonly kind: BrudOperationKind;

  /** Operation name (tool or action name) taken from the opening marker. */
  readonly name: string;

  /** Parsed parameter map; protected values are literal strings. */
  readonly parameters: Readonly<Record<string, unknown>>;

  /** Absolute 1-based line number of the opening marker. */
  readonly line: number;
}

/**
 * Resolves the protected parameter names for an operation.
 *
 * This layer is schema-agnostic: it forwards the callback it is given, and
 * `undefined` makes every brace region opaque. The type lives in the contracts
 * module so a layer that has kind schemas can supply it.
 */
export type { ProtectedParameterResolver };

const WRAPPER_OPEN = '[BRUD]';
const WRAPPER_CLOSE = '[/BRUD]';
const END_MARKER = '[END]';

/**
 * Extracts the first `[BRUD]` … `[/BRUD]` wrapper body.
 *
 * Text outside the wrapper is ignored. A missing, reversed or unterminated
 * wrapper is a parse error.
 *
 * Divergence note (best-effort helper): this function still closes at the first
 * `[/BRUD]` it finds, including one that sits inside a protected parameter
 * body. The live parser (`scanBrudDocument`) does NOT use this helper; it runs
 * a region-aware state machine that treats `[/BRUD]` as the wrapper close only
 * when no protected region is open. Use `scanBrudDocument` whenever a document
 * may carry a protected body that contains `[/BRUD]`. This helper is retained
 * for backward compatibility and for callers that only need a quick first-close
 * slice.
 *
 * @param raw - Untrusted model output.
 * @returns The body between the markers and its first-line number.
 */
export function extractWrapper(raw: string): { readonly body: string; readonly line: number } {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const open = text.indexOf(WRAPPER_OPEN);

  if (open < 0) {
    throw new BrudParseError('missing [BRUD] wrapper', lineAt(text, 0));
  }

  const close = text.indexOf(WRAPPER_CLOSE, open + WRAPPER_OPEN.length);

  if (close < 0) {
    throw new BrudParseError('unterminated [BRUD] wrapper', lineAt(text, open));
  }

  const bodyStart = open + WRAPPER_OPEN.length;

  return { body: text.slice(bodyStart, close), line: lineAt(text, bodyStart) };
}

/**
 * Scans a full document into ordered operations.
 *
 * A single state-machine pass: the first `[BRUD]` opens the wrapper; each
 * `[CALL kind name]` header resolves the protected names for `(kind, name)`
 * before its body is read; while a declared-protected `{name}` region is open,
 * `[END]`, `[CALL …]` and `[/BRUD]` are literal content and only an own-line
 * `{/name}` closes the region; `[/BRUD]` closes the wrapper only when no
 * protected region is open and the parser is between calls.
 *
 * Header form: `[CALL <kind> <name>]`, e.g. `[CALL action list_sessions]`.
 * A bare `[CALL <name>]` header names no kind and is refused.
 *
 * @param raw - Untrusted model output.
 * @param resolveProtected - Protected-parameter resolver.
 * @returns Ordered calls, each with parsed parameters.
 */
export function scanBrudDocument(
  raw: string,
  resolveProtected: ProtectedParameterResolver,
): readonly ScannedCall[] {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const open = text.indexOf(WRAPPER_OPEN);

  if (open < 0) {
    throw new BrudParseError('missing [BRUD] wrapper', lineAt(text, 0));
  }

  const openLine = lineAt(text, open);
  const bodyStart = open + WRAPPER_OPEN.length;
  const baseLine = lineAt(text, bodyStart);
  const lines = text.slice(bodyStart).split('\n');

  const calls: ScannedCall[] = [];

  let index = 0;
  let wrapperClosed = false;

  outer: while (index < lines.length) {
    const candidate = lines[index] ?? '';

    if (candidate.trim() === '') {
      index += 1;
      continue;
    }

    if (candidate.trim() === WRAPPER_CLOSE) {
      wrapperClosed = true;
      break outer;
    }

    const header = parseCallHeader(candidate.trim(), baseLine + index);

    if (header === undefined) {
      throw new BrudParseError('expected [CALL <kind> <name>]', baseLine + index);
    }

    const openingLine = baseLine + index;
    const protectedNames = resolveProtected(header.kind, header.name);
    const bodyLines: string[] = [];

    index += 1;

    let closed = false;
    let activeProtected: string | null = null;

    while (index < lines.length) {
      const current = lines[index] ?? '';
      const trimmed = current.trim();

      if (activeProtected !== null) {
        if (trimmed === closer(activeProtected)) {
          activeProtected = null;
        }

        bodyLines.push(current);
        index += 1;
        continue;
      }

      if (trimmed === END_MARKER) {
        closed = true;
        index += 1;
        break;
      }

      if (trimmed === WRAPPER_CLOSE) {
        throw new BrudParseError('missing [END] for [CALL]', openingLine);
      }

      const brace = BRACE_PATTERN.exec(trimmed);
      const braceName = brace?.[1] ?? '';

      if (
        brace !== null
        && !braceName.startsWith('/')
        && isProtected(protectedNames, braceName)
      ) {
        activeProtected = braceName;
      }

      if (CALL_PATTERN.test(trimmed)) {
        throw new BrudParseError('nested [CALL] is not allowed', baseLine + index);
      }

      bodyLines.push(current);
      index += 1;
    }

    if (!closed) {
      throw new BrudParseError('missing [END] for [CALL]', openingLine);
    }

    calls.push({
      kind: header.kind,
      name: header.name,
      parameters: parseParameters(bodyLines, protectedNames, openingLine + 1),
      line: openingLine,
    });
  }

  if (!wrapperClosed) {
    throw new BrudParseError('unterminated [BRUD] wrapper', openLine);
  }

  if (calls.length === 0) {
    throw new BrudParseError('wrapper contains no [CALL] block', baseLine);
  }

  return calls;
}

/** A parsed call header. */
interface CallHeader {
  readonly kind: BrudOperationKind;
  readonly name: string;
}

/**
 * Parses a `[CALL …]` header.
 *
 * Two tokens are `<kind> <name>`. The kind must satisfy the shared kind
 * grammar. One token names no kind, so the header is refused.
 *
 * @param trimmed - Trimmed header line.
 * @param line - Absolute 1-based line number for diagnostics.
 * @returns The header, or `undefined` when the line is not a call header.
 */
function parseCallHeader(trimmed: string, line: number): CallHeader | undefined {
  const match = CALL_PATTERN.exec(trimmed);

  if (match === null) {
    return undefined;
  }

  const first = match[1] ?? '';
  const second = match[2];

  if (first === '') {
    throw new BrudParseError('empty operation name in [CALL]', line);
  }

  if (second === undefined) {
    throw new BrudParseError('operation kind is required in [CALL]', line);
  }

  if (second === '') {
    throw new BrudParseError('empty operation name in [CALL]', line);
  }

  if (!isValidBrudKind(first)) {
    throw new BrudParseError(`invalid operation kind "${first}"`, line);
  }

  return { kind: first, name: second };
}

/** Whether a parameter is protected for an operation whose schema is known. */
function isProtected(
  protectedNames: readonly string[] | undefined,
  name: string,
): boolean {
  return protectedNames === undefined || protectedNames.includes(name);
}

/** The own-line closer form for a protected parameter. */
function closer(name: string): string {
  return `{/${name}}`;
}

/** Computes the 1-based line number of a string offset. */
function lineAt(text: string, offset: number): number {
  let line = 1;

  for (let index = 0; index < offset; index += 1) {
    if (text[index] === '\n') {
      line += 1;
    }
  }

  return line;
}