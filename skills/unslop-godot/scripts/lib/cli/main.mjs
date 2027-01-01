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
import { newGame } from './commands/new.mjs';
import { playtest } from './commands/playtest.mjs';
import { probe } from './commands/probe.mjs';
import { report } from './commands/report.mjs';
import { rules } from './commands/rules.mjs';
import { scan } from './commands/scan.mjs';
import { upgrade } from './commands/upgrade.mjs';
import { version } from './commands/version.mjs';
import { invocation, noProjectNote, packageVersion } from './context.mjs';
import { helpFor, printedHelp, shortHelp } from './help.mjs';
import { io } from './io.mjs';

export { invocation, packageVersion } from './context.mjs';

const COMMANDS = Object.assign(Object.create(null), {
  new: newGame, scan, upgrade, check, probe, playtest, fix, report, backup, restore,
  rules, lookup, explain, facts: factsCommand, version, init, doctor, mcp, hook,
});

const HELP_WORDS = new Set(['help', '--help', '-h']);
const VERSION_WORDS = new Set(['--version', '-v']);

/** A word that is no command, in one line: the nearest command if there is one, and where the list is. */
function noSuchCommand(word) {
  const close = nearest(word, Object.keys(COMMANDS), { limit: 1 })[0];
  io.err(`unslop-godot: no command called "${word}".${close ? ` Did you mean ${close}?` : ''} Run ${invocation()} --help to list them.\n`);
  return 2;
}

export async function main(argv) {
  const [command, ...rest] = argv;
  if (HELP_WORDS.has(command)) {
    const topic = rest[0];
    if (topic && !topic.startsWith('-') && !COMMANDS[topic]) return noSuchCommand(topic);
    io.out(COMMANDS[topic] ? helpFor(topic) : printedHelp());
    return 0;
  }
  if (VERSION_WORDS.has(command)) {
    io.out(`${packageVersion()}\n`);
    return 0;
  }
  if (!command || command.startsWith('-')) {
    if (findProjectRoot(process.cwd())) return scan(argv, { preview: true });
    // Nothing to scan here: say so as `scan` does, and show only the commands, not the whole help.
    const note = noProjectNote(process.cwd());
    io.err(`unslop-godot: ${note[0].toLowerCase()}${note.slice(1)}\n\n${shortHelp()}`);
    return 2;
  }
  const run = COMMANDS[command];
  if (!run) return noSuchCommand(command);
  if (rest.includes('--help') || rest.includes('-h')) {
    io.out(helpFor(command));
    return 0;
  }
  return run(rest);
}
