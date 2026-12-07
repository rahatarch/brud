import { parseArgs, UsageError, type FlagSpec, type ParsedArgs } from './core/args.js';
import { CommandError, describeError } from './core/errors.js';
import type { Io } from './core/io.js';
import { about, logo, showsBrand } from './core/brand.js';
import { readOwnPackage } from './core/project.js';
import { styleFrom, type Style } from './core/report.js';
import { ADD_FLAGS, runAdd } from './commands/add/index.js';
import { CALL_FLAGS, runCall } from './commands/call/index.js';
import { CHECK_FLAGS, runCheck } from './commands/check/index.js';
import { DOCTOR_FLAGS, runDoctor } from './commands/doctor/index.js';
import { INIT_FLAGS, runInit } from './commands/init/index.js';
import { INSPECT_FLAGS, runInspect } from './commands/inspect/index.js';
import { PACK_FLAGS, runPack } from './commands/pack/index.js';
import { SEAL_FLAGS, runSeal } from './commands/seal/index.js';
import { RUN_FLAGS, runRun } from './commands/run/index.js';
import { MCP_FLAGS, runMcp } from './commands/mcp/index.js';
import { CONNECT_FLAGS, runConnect } from './commands/connect/index.js';
import { WRAP_FLAGS, runWrap } from './commands/wrap/index.js';
import { SEARCH_FLAGS, runSearch } from './commands/search/index.js';

interface Command {
  readonly summary: string;
  readonly usage: string;
  readonly flags: FlagSpec;
  readonly run: (io: Io, style: Style, args: ParsedArgs) => Promise<number>;
}

const COMMANDS: Readonly<Record<string, Command>> = {
  doctor: { summary: 'Check this machine, the composition and the daemon (read-only)', usage: 'brud doctor [config] [--option key=value]', flags: DOCTOR_FLAGS, run: runDoctor },
  init: { summary: 'Scaffold a project that passes doctor and npm test', usage: 'brud init [name] [--kind] [--guest] [--install | --no-install] | brud init --finish [dir]', flags: INIT_FLAGS, run: runInit },
  check: { summary: 'Boot the composition in a scratch state and report problems', usage: 'brud check [config] [--option key=value]', flags: CHECK_FLAGS, run: runCheck },
  run: { summary: 'Boot a kernel (or the daemon) and route Brud text from stdin', usage: 'brud run [config] [--daemon] [--state dir] [--cap c] [--tier ui|ai]', flags: RUN_FLAGS, run: runRun },
  call: { summary: 'Send one Brud document and print the route result', usage: 'brud call <text|-> [--file path] [--config path] [--daemon] [--tier ui|ai] [--cap c]', flags: CALL_FLAGS, run: runCall },
  kinds: { summary: 'List the kinds and operations a composition owns', usage: 'brud kinds [config]', flags: INSPECT_FLAGS, run: (io, style, args) => runInspect(io, style, args, 'kinds') },
  inspect: { summary: 'List participants, kinds, exposures, requirements and who can resolve each', usage: 'brud inspect [config] [--cap c]', flags: INSPECT_FLAGS, run: (io, style, args) => runInspect(io, style, args, 'all') },
  add: { summary: 'Add a Brud participant package (inspected before it is installed)', usage: 'brud add <name[@version] | ./file.tgz | ./folder> [--dry-run] [--write] [--allow-scripts] [--config path]', flags: ADD_FLAGS, run: runAdd },
  pack: { summary: 'Build a caged participant package (experimental)', usage: 'brud pack [dir] [--out dir] [--verify]', flags: PACK_FLAGS, run: runPack },
  wrap: { summary: 'Generate BrudOS participants and a composition from an existing codebase', usage: 'brud wrap <target-path> [--out dir] [--config path] [--mcp] [--force] [--dry-run] [--curate] [--add-tool op] [--allow-list file]', flags: WRAP_FLAGS, run: runWrap },
  search: { summary: 'Find operation names that match a capability you want to expose', usage: 'brud search <query> [--target dir]', flags: SEARCH_FLAGS, run: runSearch },
  seal: { summary: 'Generate the build seal for a composition (a builder runs it once per release)', usage: 'brud seal [config] [--out file]', flags: SEAL_FLAGS, run: runSeal },
  mcp: { summary: 'Start the @brud/mcp stdio bridge for AI clients', usage: 'brud mcp [--config path] [--home dir] [--client name]', flags: MCP_FLAGS, run: runMcp },
  connect: { summary: 'Configure Claude, Claude Code, Cursor, Windsurf, Antigravity, Kilo Code, Hermes Agent, Zed, DeepSeek Harness, or Cline for BrudOS MCP', usage: 'brud connect <claude|claude-code|cursor|windsurf|antigravity|kilo|hermes|zed|dsh|cline> [--global] [--force] [--home dir] [--url http://127.0.0.1:port/mcp] [--token-file path] [--name server]', flags: CONNECT_FLAGS, run: runConnect },
};

/** Exit codes, documented in `brud --help`. */
export const EXIT = { ok: 0, failure: 1, usage: 2 } as const;

function helpText(brand = ''): string {
  const width = Math.max(...Object.keys(COMMANDS).map((name) => name.length));
  const rows = Object.entries(COMMANDS).map(([name, command]) => `  ${name.padEnd(width)}  ${command.summary}`);

  return `${brand}brud ${readOwnPackage().version} - set up, check, run, call and package BrudOS participants\n\nUsage: brud <command> [options]\n\nCommands:\n${rows.join('\n')}\n\nGlobal options:\n  --json        machine-readable output\n  --home <dir>  daemon home (default: $BRUD_DAEMON_HOME or ~/.brud)\n  --no-color    plain output\n  --help        show help (also \`brud <command> --help\`)\n  --version     show the version\n\nExit codes: 0 success, 1 a problem was found or the command failed, 2 the command line was wrong.\n`;
}

/**
 * Runs one `brud` invocation and returns its exit code. Nothing here exits the
 * process, so tests drive it directly.
 */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  const [name, ...rest] = argv;

  if (name === undefined || name === '--help' || name === '-h' || name === 'help') {
    io.out(helpText(showsBrand(io, argv) ? `${logo(io, argv)}\n` : ''));

    return EXIT.ok;
  }

  if (name === '--version' || name === '-v') {
    // A person at a terminal sees the brand, the licence and the credits; a script gets the bare version.
    io.out(showsBrand(io, argv) ? `${logo(io, argv)}\n${about()}` : `${readOwnPackage().version}\n`);

    return EXIT.ok;
  }

  const command = COMMANDS[name];

  if (command === undefined) {
    io.err(`brud: unknown command "${name}"\n\n${helpText()}`);

    return EXIT.usage;
  }

  try {
    const args = parseArgs(rest, command.flags);

    if (args.flags.get('help') === true) {
      io.out(`${command.usage}\n\n${command.summary}\n`);

      return EXIT.ok;
    }

    return await command.run(io, styleFrom(io, args.flags), args);
  } catch (error: unknown) {
    if (error instanceof UsageError) {
      io.err(`brud ${name}: ${error.message}\nusage: ${command.usage}\n`);

      return EXIT.usage;
    }

    const { code, message } = describeError(error);

    io.err(`brud ${name}: ${error instanceof CommandError || code !== undefined ? `${code ?? ''} ${message}`.trim() : message}\n`);

    return EXIT.failure;
  }
}
