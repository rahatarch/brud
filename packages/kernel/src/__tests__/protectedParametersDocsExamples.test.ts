/**
 * H2: every Brud example the documentation gained parses with the real Parser.
 *
 * The examples describe a `doc` kind, so the test supplies that operation's
 * declared protected names the way the Router would, and checks the values a
 * reader would expect. A page that shows a form the Parser refuses fails here.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { scanBrudDocument } from '../../services/Parser/parser/scanner.js';

const DOCS = new URL('../../../../docs-next/', import.meta.url);

const PAGES = [
  '03-concepts/kinds-and-the-brud-syntax.md',
  '02-getting-started/own-a-kind-and-route-text.md',
  '07-reference/cheat-sheet.md',
] as const;

/** Every ```text fenced block in one page. */
async function textBlocks(page: string): Promise<string[]> {
  const source = await readFile(fileURLToPath(new URL(page, DOCS)), 'utf8');
  const blocks: string[] = [];
  const pattern = /```text\n([\s\S]*?)```/gu;

  for (const match of source.matchAll(pattern)) {
    blocks.push(match[1] ?? '');
  }

  return blocks;
}

/** The kind-level protected names the documented `doc` examples rely on. */
const resolveDoc = (kind: string, name: string): readonly string[] | undefined =>
  kind === 'doc' && name === 'write' ? ['content'] : undefined;

describe('H2: documented Brud examples parse', () => {
  it('every wrapper example in the three pages parses with the real scanner', async () => {
    let checked = 0;

    for (const page of PAGES) {
      for (const [index, block] of (await textBlocks(page)).entries()) {
        if (!block.includes('[BRUD]')) {
          continue;
        }

        const calls = scanBrudDocument(block, resolveDoc);

        assert.ok(calls.length > 0, `H2: ${page} example ${String(index)} must contain a call`);
        checked += 1;
      }
    }

    assert.ok(checked >= 2, 'H2: the pages must still carry parseable wrapper examples');
  });

  it('the mixed example delivers the literal body and the one-line path', async () => {
    const calls = scanBrudDocument(
      [
        '[BRUD]',
        '[CALL doc write]',
        'path: notes/today.md',
        '{content}',
        '# Today',
        '',
        '- ship the kernel change',
        '- call Sam at 14:00',
        '{/content}',
        '[END]',
        '[/BRUD]',
      ].join('\n'),
      resolveDoc,
    );

    assert.equal(calls[0]?.parameters.path, 'notes/today.md', 'H2: the one-line parameter must arrive as written');
    assert.equal(
      calls[0]?.parameters.content,
      '# Today\n\n- ship the kernel change\n- call Sam at 14:00',
      'H2: the documented block body must arrive literally',
    );
  });
});
