/**
 * Documentation sanitization. Documentation is untrusted data; before it reaches
 * a manifest or MCP description it is normalized and stripped of bidi controls,
 * zero-width and other invisible characters, and non-printable control codes.
 */

/** Unicode format characters (Cf) that can hide or reorder text. */
const INVISIBLE_AND_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD]/gu;

/** Non-printable control codes, excluding tab and newline which are meaningful whitespace. */
const CONTROL_CODES = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu;

const MAX_DOC_LENGTH = 2000;

/**
 * Normalizes and sanitizes documentation text: NFC normalization, removal of
 * invisible/bidi/control characters, collapsed whitespace, and a length bound.
 */
export function sanitizeDoc(text: string): string {
  const normalized = text.normalize('NFC').replace(INVISIBLE_AND_BIDI, '').replace(CONTROL_CODES, '');
  const collapsed = normalized.replace(/[ \t]+/gu, ' ').replace(/\s*\n\s*/gu, ' ').trim();

  return collapsed.length > MAX_DOC_LENGTH ? collapsed.slice(0, MAX_DOC_LENGTH).trimEnd() : collapsed;
}
