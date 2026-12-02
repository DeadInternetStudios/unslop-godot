// Command line entry. Each command returns an exit code.

import { findProjectRoot } from '../project/project.mjs';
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
import { io } from './io.mjs';

export { invocation, packageVersion } from './context.mjs';

const HELP = `unslop-godot ${packageVersion()}

unslop-godot fixes Godot code. It does not write new features.
It finds the mistakes AI assistants make in Godot 4 projects, says why each one
breaks, and shows the exact change.

Usage: unslop-godot [command] [options]

Run it with no command inside a Godot project to scan the project and preview the
safe fixes.

Commands:
  scan [path]       Check a Godot project (default: the current folder)
  check [path]      Have a real Godot load the project, on a copy, and say what it printed
  probe [path]      Play a scene at two frame rates and two physics rates, on a copy: what moves differently?
  fix [path]        Apply the safe fixes, or show them as a diff with --dry-run
  report [path]     What was fixed, what needs you, and how it was checked
  backup [path]     Copy the files a fix may change into .unslop/backups
  restore [stamp]   Put a backup back (--list shows them)
  rules             List every rule
  explain <ID>      Why a rule exists, with an example and its fix
  explain "<text>"  What a message from Godot means, and what to change (or --log <file>, or - for standard input)
  lookup <name>     Does this class, member, annotation or function exist? Since when?
  facts             Which Godot versions the facts cover
  version [path]    The project's Godot version, the Godot binaries found, and how they match
  init [path]       Set a project up so an agent uses this tool: settings, agent hooks, a copy of the skill
  doctor [path]     Is the tool ready here? Node, facts, Godot binaries, git and the agent setup
  mcp               Serve these commands to an agent over the Model Context Protocol (standard input and output)
  hook <event>      For agent hooks: session-start or post-edit, with the host's JSON on standard input

Options for scan and fix:
  --godot <ver>     Target Godot version (default: the one in project.godot)
  --only <ids>      Run only these rules (V010, V*, D00?), comma separated (--rules means the same)
  --skip <ids>      Skip these rules
  --tier <name>     fix: auto (default) or review, which adds the fixes that need a look
  --dry-run         fix, init: print what would change and change nothing
  --allow-dirty     fix: write even when git has uncommitted changes and no backup exists
  --backup          fix: make a backup first when one is needed
  --files <paths>   scan and fix: only these files, comma separated
  --changed         scan: only the files git says changed since the last commit
  --min-confidence <c>  scan: hide findings that are less sure than high, medium, context or judgment
  --fail-on <level> scan: exit 1 for error (default), warning, advisory or never
  --all             scan: ignore the ignore and paths_exclude of .unslop.toml
  --json            scan, fix, check, probe, report, version, doctor, init, lookup, explain, rules, facts: print one JSON document (docs/json.md describes it)
  --binary <path>   check: the Godot executable to use (default: the one that matches the project)
  --strict          check: also turn on the warnings that find typed-code mistakes
  --deep            check: also build each scene (runs the _init of attached scripts)
  --timeout <s>     check: seconds to wait for each engine run (default 120)
  --scene <res>     probe: the scene to play (default: the main scene)
  --seconds <n>     probe: game time to play (default 3)
  --fps <a,b>       probe: the two frame rates to compare (default 30,144)
  --ticks <a,b>     probe: the two physics tick rates to compare (default 30,120)
  --actions <list>  probe: keys to press, as action:from-to or action:at (default: hold the move-right action)
  --track <names>   probe: follow these nodes (names or classes) instead of every scripted node
  --raw <folder>    probe: save what each engine run printed, to look at or to report a problem
  --keep            report: do not end the session
  --copy            init: copy the skill into the project (.agents/skills) and point the hooks at the copy
  --update          init --copy: replace an older copy
  --claude, --cursor, --codex  init: set up this agent even when its folder is not there yet
  --mcp             init: also add the MCP server to each agent's settings
  --workspace <dir> init: where the agent files go (default: the git repository, else the project)
  --host <name>     hook: claude or cursor (default: told apart from the JSON)
  --list            mcp: print the tools and exit
  --log <file>      explain: read a log, or messages saved from Godot's output (- reads standard input)
  --verbose         scan: say why on every finding, not once per rule
  --short           scan: one line per finding, file:line:col: severity ID message
  --preview         scan: also show the diff of the safe fixes
  --project <dir>   Where the project is, when it is not the folder you are in or the path you gave
  --no-color        Plain text

Exit codes:
  0  It ran. For scan, nothing reached --fail-on.
  1  scan: a finding at --fail-on or worse. check: an engine error. probe: a node that runs differently.
     lookup: a name it does not know. explain: a text with no message of Godot's that it knows.
  2  It could not run, or it refused: a bad option, no project, a fix that would overwrite uncommitted
     work, an engine that crashed or ran out of time.

Files and variables:
  .unslop/              In the project: what the last scans saw, which report compares against, and backups.
                        It ignores itself, so git does not list it. UNSLOP_NO_STATE=1 writes none of it.
  .unslop.toml          The project's settings. init writes one with every line commented out but one.
  UNSLOP_GODOT, GODOT_BIN  The Godot executable that check and probe use (--binary beats both).

What it cannot do: it reads GDScript, scenes, resources, shaders and project.godot of Godot 4. It does
not read C#, nodes the game makes while it runs, or names built in strings, and it does not port a
Godot 3 project. A class from an addon whose folder is not in the project gets advice, not an error.
It has run on macOS only. A finding marked (likely) or (unsure) is a lead to read, not a verdict. scan
needs no Godot binary; check and probe need one.
`;

const HELP_WORDS = new Set(['help', '--help', '-h']);
const VERSION_WORDS = new Set(['--version', '-v']);

export async function main(argv) {
  const [command, ...rest] = argv;
  if (HELP_WORDS.has(command)) {
    io.out(HELP);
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
    io.out(HELP);
    return 0;
  }
  switch (command) {
    case 'scan': return scan(rest);
    case 'check': return check(rest);
    case 'probe': return probe(rest);
    case 'fix': return fix(rest);
    case 'report': return report(rest);
    case 'backup': return backup(rest);
    case 'restore': return restore(rest);
    case 'rules': return rules(rest);
    case 'lookup': return lookup(rest);
    case 'explain': return explain(rest);
    case 'facts': return factsCommand(rest);
    case 'version': return version(rest);
    case 'init': return init(rest);
    case 'doctor': return doctor(rest);
    case 'mcp': return mcp(rest);
    case 'hook': return hook(rest);
    default:
      io.err(`unslop-godot: unknown command "${command}"\n\n${HELP}`);
      return 2;
  }
}
