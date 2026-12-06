import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ValidationWorkspacePort } from '../contracts/IValidationService.js';
import { CommandScannerEngine } from '../engine/CommandScannerEngine.js';
import {
  WRAPPER_COMMANDS,
  scanCommand,
  splitCommandSegments,
  splitOnOperators,
  stripWrapper,
  stripWrapperPrefix,
} from '../engine/commandPatterns.js';
import { trimTrailingDotsAndSpaces } from '../engine/pathLexicon.js';

const SEGMENT_OPERATORS = ['&&', '||', ';', '|'];
const PARENTHESIS_OPERATORS = ['&&', '||', ';', '|', '(', ')'];
const CD_WRAPPER_COMMANDS = ['sudo', 'doas', 'env', 'nice', 'nohup', 'setsid', 'timeout', 'command', 'exec'];

/** Best of several runs, so one allocation pause cannot fail the budget. */
function fastestRunMs(run: () => void, runs = 5): number {
  run();

  let fastest = Number.POSITIVE_INFINITY;

  for (let index = 0; index < runs; index += 1) {
    const started = process.hrtime.bigint();
    run();
    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    fastest = Math.min(fastest, elapsed);
  }

  return fastest;
}

function workspaceOf(roots: readonly string[], primaryRoot: string): ValidationWorkspacePort {
  return {
    roots,
    primaryRoot,
    resolve: async (userPath: string) => {
      throw new Error(`resolve is not part of the command scanner contract: ${userPath}`);
    },
    toAbsolutePath: (kernelPath: string) => kernelPath,
  };
}

describe('command segment splitting', () => {
  const cases: readonly [string, readonly string[]][] = [
    ['a && b', ['a', 'b']],
    ['a  &&  b', ['a', 'b']],
    ['a||b;c|d', ['a', 'b', 'c', 'd']],
    ['a && && b', ['a', 'b']],
    ['a && ', ['a']],
    [' && a', ['a']],
    ['a ||| b', ['a', 'b']],
    ['echo hi', ['echo hi']],
    ['  ', []],
    ['', []],
  ];

  for (const [input, expected] of cases) {
    it(`splits ${JSON.stringify(input)}`, () => {
      assert.deepEqual(splitCommandSegments(input), expected);
    });
  }
});

describe('raw operator splitting', () => {
  it('keeps empty parts and drops surrounding whitespace', () => {
    assert.deepEqual(splitOnOperators('a  &&  b', SEGMENT_OPERATORS), ['a', 'b']);
    assert.deepEqual(splitOnOperators('a && ', SEGMENT_OPERATORS), ['a', '']);
    assert.deepEqual(splitOnOperators('', SEGMENT_OPERATORS), ['']);
  });

  it('splits on parentheses for cd chain evaluation', () => {
    assert.deepEqual(splitOnOperators('(a) ; b', PARENTHESIS_OPERATORS), ['', 'a', '', 'b']);
  });
});

describe('wrapper prefix stripping', () => {
  const cases: readonly [string, string][] = [
    ['rm -rf /', 'rm -rf /'],
    ['sudo rm -rf /', 'rm -rf /'],
    ['sudo env A=1 rm -rf /', 'A=1 rm -rf /'],
    ['env A=1 sudo rm -rf /', 'rm -rf /'],
    ['xargs -0 rm -rf', 'rm -rf'],
    ['timeout 30 rm -rf /', 'rm -rf /'],
    ['stdbuf -o0 rm', 'rm'],
    ['nice -n 5 rm', '5 rm'],
    ['sudo -x', '-x'],
    ['sudo', 'sudo'],
    ['command cd /outside', 'cd /outside'],
    ['A=1)rm -rf /sudo sudo /', '/'],
    ['A=1 sud\ncommand ', 'A=1 sud\ncommand'],
    ["A=1 '-command\nsudo rm", 'rm'],
    ['stdbuf=_\n&& sudo A.', 'stdbuf=_\n&& sudo A.'],
  ];

  for (const [input, expected] of cases) {
    it(`strips ${JSON.stringify(input)}`, () => {
      assert.equal(stripWrapper(input), expected);
    });
  }

  it('recognises the documented wrapper vocabulary', () => {
    assert.ok((WRAPPER_COMMANDS as readonly string[]).includes('xargs'));
    assert.equal(stripWrapperPrefix('builtin cd /x'), 'cd /x');
    assert.equal(stripWrapperPrefix('builtin cd /x', CD_WRAPPER_COMMANDS), 'builtin cd /x');
  });

  it('lets an assignment value stop at a line terminator', () => {
    assert.equal(stripWrapperPrefix('A=1 sud\ncommand '), '');
    assert.equal(stripWrapperPrefix('stdbuf=_\n&& sudo A.'), 'stdbuf=_\n&& sudo A.');
  });
});

describe('Windows trailing dot and space trimming', () => {
  const cases: readonly [string, string][] = [
    ['name', 'name'],
    ['name...   ', 'name'],
    ['...', ''],
    ['   ', ''],
    ['a..b..', 'a..b'],
    ['a . ', 'a'],
  ];

  for (const [input, expected] of cases) {
    it(`trims ${JSON.stringify(input)}`, () => {
      assert.equal(trimTrailingDotsAndSpaces(input), expected);
    });
  }
});

describe('adversarial input stays linear', () => {
  it('trims a 10k dot and space run', () => {
    const input = `x${'. '.repeat(5000)}`;
    const elapsed = fastestRunMs(() => trimTrailingDotsAndSpaces(input));

    assert.equal(trimTrailingDotsAndSpaces(input), 'x');
    assert.ok(elapsed < 2, `trim took ${elapsed.toFixed(3)} ms`);
  });

  it('splits a 10k whitespace chain', () => {
    const input = `${' '.repeat(5000)}&&${' '.repeat(5000)}rm`;
    const elapsed = fastestRunMs(() => splitCommandSegments(input));

    assert.deepEqual(splitCommandSegments(input), ['rm']);
    assert.ok(elapsed < 2, `split took ${elapsed.toFixed(3)} ms`);
  });

  it('strips a 4000-assignment chain', () => {
    const input = `A=${' A='.repeat(4000)}x`;
    const elapsed = fastestRunMs(() => stripWrapper(input));

    assert.equal(stripWrapper(input), input);
    assert.ok(elapsed < 2, `strip took ${elapsed.toFixed(3)} ms`);
  });

  it('scans a 10k whitespace gap after a wrapper', () => {
    const input = `sudo${' '.repeat(10000)}rm`;
    const elapsed = fastestRunMs(() => stripWrapperPrefix(input));

    assert.equal(stripWrapperPrefix(input), `rm${''}`);
    assert.ok(elapsed < 2, `prefix scan took ${elapsed.toFixed(3)} ms`);
  });

  it('scans an assignment-heavy command', () => {
    const input = `env ${'A=1 '.repeat(3000)}rm -rf /`;
    const elapsed = fastestRunMs(() => scanCommand(input));

    assert.equal(scanCommand(input)?.rule, 'CMD.RM_ROOT');
    assert.ok(elapsed < 2, `scan took ${elapsed.toFixed(3)} ms`);
  });

  it('evaluates a 10k cd chain', () => {
    const scanner = new CommandScannerEngine(
      workspaceOf(['/ws'], '/ws'),
      { homeDirectory: '/home/dev', flavor: 'posix' },
    );
    const command = `cd ${'../x'.repeat(2500)}`;
    const elapsed = fastestRunMs(() => scanner.evaluateChain(command, '/ws'));

    assert.equal(scanner.evaluateChain(command, '/ws').rule, 'PATH.CWD_ESCAPE');
    assert.ok(elapsed < 2, `chain took ${elapsed.toFixed(3)} ms`);
  });
});
