// Command line entry. Each command returns an exit code.

import { findProjectRoot } from '../project/project.mjs';
import { nearest } from '../util/distance.mjs';
import { backup, restore } from './commands/backup.mjs';
import { check } from './commands/check.mjs';
import { doctor } from './commands/doctor.mjs';
import { explain } from './commands/explain.mjs';
import { factsCommand } from './commands/facts.mjs';
import { fix } from './commands/fix.mjs';
import { hook } from './commands/hook.mjs';
import { init } from './commands/init.mjs';
import { lookup } from './commands/lookup.mjs';
import { mcp } from './commands/mcp.mjs';
import { probe } from './commands/probe.mjs';
import { report } from './commands/report.mjs';
import { rules } from './commands/rules.mjs';
import { scan } from './commands/scan.mjs';
import { version } from './commands/version.mjs';
import { packageVersion } from './context.mjs';
import { HELP, helpFor } from './help.mjs';
import { io } from './io.mjs';

export { invocation, packageVersion } from './context.mjs';

const COMMANDS = Object.assign(Object.create(null), {
  scan, check, probe, fix, report, backup, restore, rules, lookup, explain, facts: factsCommand, version, init, doctor, mcp, hook,
});

const HELP_WORDS = new Set(['help', '--help', '-h']);
const VERSION_WORDS = new Set(['--version', '-v']);

export async function main(argv) {
  const [command, ...rest] = argv;
  if (HELP_WORDS.has(command)) {
    io.out(COMMANDS[rest[0]] ? helpFor(rest[0]) : HELP);
    return 0;
  }
  if (VERSION_WORDS.has(command)) {
    io.out(`${packageVersion()}\n`);
    return 0;
  }
  if (!command || command.startsWith('-')) {
    if (findProjectRoot(process.cwd())) return scan(argv, { preview: true });
    io.out(HELP);
    return 0;
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    io.out(COMMANDS[command] ? helpFor(command) : HELP);
    return 0;
  }
  const run = COMMANDS[command];
  if (!run) {
    const close = nearest(command, Object.keys(COMMANDS), { limit: 1 })[0];
    io.err(`unslop-godot: no command called "${command}".${close ? ` Did you mean ${close}?` : ''} unslop-godot --help lists them.\n`);
    return 2;
  }
  return run(rest);
}
