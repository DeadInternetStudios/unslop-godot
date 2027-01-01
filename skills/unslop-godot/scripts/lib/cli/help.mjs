// The help: one text, and the part of it that each command needs. The words are written once, here.
// An option row names the commands that take it before a colon (`fix: ...`, `scan, fix and check: ...`).
// A row that names none is for every command that takes the option, and `specs.mjs` says which those are.
// Every line stays within 100 columns, so a terminal that is not wide does not break a row.

import { EVERYWHERE } from './args.mjs';
import { invocation, packageVersion } from './context.mjs';
import { dashed, optionsOf } from './specs.mjs';

/** What exit code 1 means, for the commands that have a meaning for it. */
const EXIT_ONE = {
  scan: 'a finding at --fail-on or worse',
  upgrade: 'a new finding at --fail-on or worse, or an incomplete script parse',
  check: 'an engine error',
  probe: 'a node that runs differently',
  playtest: 'a failed step or a game error',
  lookup: 'a name it does not know',
  explain: "a text with no message of Godot's that it knows",
};

/** The exit codes of one command, or of all of them. The text of both is written here, from this one table. */
function exitCodes(command) {
  if (command === 'playtest') {
    return [
      '  0  The steps passed, or the scene was inspected.',
      `  1  playtest: ${EXIT_ONE.playtest}.`,
      '  2  Setup failed or the run was incomplete.',
    ].join('\n');
  }
  const one = Object.entries(EXIT_ONE).filter(([name]) => !command || name === command).map(([name, text]) => `${name}: ${text}.`);
  return [
    '  0  It ran.',
    ...one.map((row, i) => `${i ? '     ' : '  1  '}${row}`),
    '  2  It could not run, or it refused: a bad option, no project, a fix over uncommitted',
    '     work, an engine that crashed or timed out, or an incomplete playtest.',
  ].join('\n');
}

const PLAYTEST_STEPS = `Playtest steps:
  Playtest runs a trusted project on a temporary copy and prints its results.
  With no steps, it inspects the starting scene and lists visible buttons and labels.
  Give either repeated --step options or a --plan file, with up to 64 steps of 512 characters each.
  Plan files can be up to 64 KiB. Relative plan paths start at the current folder.
  Blank lines and lines starting with # are skipped in plan files.

  click Draw blade      Click a button by exact text or absolute /root/... node path.
  see Hello, world      Check for exact visible text or a visible Control at a /root/... path.
  press ui_accept       Press and release an InputMap action.
  scene res://menu.tscn Check that this is the current scene.
  paused true           Check whether the scene tree is paused (true or false).
  wait 30               Wait 1 to 600 frames.`;

export const HELP = `unslop-godot ${packageVersion()}

unslop-godot finds and fixes mistakes AI assistants make in Godot 4 projects.
It says why each one breaks and shows the exact change.

Usage: unslop-godot [command] [options]
       unslop-godot <command> --help      the options of one command

Examples:
  unslop-godot new raincut          copy the bundled Raincut starter game
  unslop-godot playtest raincut --step "click Draw blade"
  unslop-godot                        scan this project and preview the safe fixes
  unslop-godot fix --dry-run          show the safe fixes as a diff and write nothing
  unslop-godot fix                    write them (git must be clean, or add --backup)
  unslop-godot explain V010           why a rule exists, with an example and its fix
  unslop-godot lookup move_and_slide  does it exist in your Godot version, and since when?
  unslop-godot check                  have a real Godot load the project and say what it printed

Commands:
  scan [path]       Check a Godot project (default: the current folder)
  new <folder>      Copy the bundled Raincut game into a new folder
  upgrade [path]    Compare the project with a newer Godot release without editing files
  check [path]      Have a real Godot load the project, on a copy, and say what it printed
  probe [path]      Play a scene under two frame and tick rates, on a copy: what moves differently?
  playtest [path]   Inspect or test a trusted game on a copy
  fix [path]        Apply the safe fixes, or show them as a diff with --dry-run
  report [path]     Markdown summary to hand over: what changed, what needs you, how it was checked
  backup [path]     Copy the files a fix may change into .unslop/backups
  restore [stamp]   Put a backup back (--list shows them)
  rules             List every rule
  explain <ID>      Why a rule exists, with an example and its fix
  explain "<text>"  What a message from Godot means, and what to change
  lookup <name>     Does this class, member, annotation or function exist? Since when?
  facts             Which Godot versions the facts cover
  version [path]    The project's Godot version, the Godot binaries found, and how they match
  init [path]       Set up a project for an agent: settings, hooks, a skill copy
  doctor [path]     Is the tool ready here? Node, facts, Godot binaries, git and the agent setup
  mcp               Serve these commands to an agent over the Model Context Protocol
  hook <event>      For agent hooks: session-start or post-edit, with JSON on standard input

Options:
  --godot <ver>          Target Godot version (default: the one in project.godot)
  --project <dir>        Where the project is, if not here or at the path you gave
  --json                 Print one JSON document instead of text (docs/json.md describes it)
  --no-color, --color    Plain text, or color even when the output is not a terminal

  --only, --rules <ids>  scan, fix: run only these rules (V010, V*, D00?), comma separated
  --skip <ids>           scan, fix: skip these rules
  --files <paths>        scan, fix, check: only these files, comma separated
  --changed              scan: only the files git says changed since the last commit
  --all                  scan: ignore the ignore and paths_exclude of .unslop.toml
  --min-confidence <c>   scan: hide findings below high, medium (likely), context or judgment
  --fail-on <level>      scan: exit 1 for error (default), warning, advisory or never
  --verbose              scan: say why on every finding, not once per rule
  --short                scan: plain lines (file:line:col: severity ID message), no wrap, no color
  --width <n>            scan: wrap at n columns, 60 to 400 (0: never). Default: the terminal width
  --preview              scan: also show the diff of the safe fixes

  --to <ver>             upgrade: required destination release, e.g. --to 4.8
  --from <ver>           upgrade: starting release (default: the project target)
  --engine               upgrade: also load copies with both matching stable engines
  --fail-on <level>      upgrade: new issues only, error (default), warning, advisory or never

  --tier <name>          fix: auto (default) or review, which adds the fixes that need a look
  --dry-run              fix, init, new: print what would change
  --allow-dirty          fix: write even when git has uncommitted changes and no backup exists
  --backup               fix: copy the files first when git cannot undo the fix

  --binary <path>        check, probe, playtest, version, doctor: the Godot executable to use
  --timeout <s>          check, probe: seconds to wait per engine run (check 120, probe 60)
  --strict               check: also turn on the warnings that find typed-code mistakes
  --deep                 check: also build each scene (runs the _init of attached scripts)

  --scene <res>          probe, playtest: the scene to play (default: the main scene)
  --seconds <n>          probe: game time to play (default 3)
  --fps <a,b>            probe: the two frame rates to compare (default 30,144)
  --ticks <a,b>          probe: the two physics tick rates to compare (default 30,120)
  --actions <list>       probe: actions to press, as move_right:0-2,jump:0.5 (default: move right)
  --track <names>        probe: follow these nodes (names or classes), not every scripted node
  --raw <folder>         probe: save what each engine run printed, for reading or a bug report
  --fail-on <level>      probe: exit 1 for fail (default), warn or never

  --timeout <s>          playtest: seconds per engine run, from 5 to 600 (default 60)
  --step <step>          playtest: one step (repeat the option for each step)
  --plan <file>          playtest: UTF-8 plan with one step per line

  --limit <n>            report: list at most n items in each section, and count the rest
  --keep                 report: keep the session open (a report ends it by default)
  --list                 restore: show the backups instead of putting one back
  --status <names>       rules: only rules with this status, such as planned or engine
  --family <letters>     rules: only these families, such as V or D
  --all                  rules: list the rules that do not scan yet too
  --log <file>           explain: read a saved log of Godot's output (- reads standard input)

  --copy                 init: copy the skill to .agents/skills and aim the hooks at it
  --update               init: with --copy, replace an older copy
  --claude               init: set up Claude Code even when its folder is not there yet
  --cursor               init: the same for Cursor
  --codex                init: the same for Codex
  --mcp                  init: also add the MCP server to each agent's settings
  --workspace <dir>      init: where the agent files go (default: the git repository or the project)
  --list                 mcp: print the tools and exit
  --host <name>          hook: claude or cursor (default: told apart from the JSON)

${PLAYTEST_STEPS}

Exit codes:
${exitCodes()}

Files and variables:
  .unslop/              In the project: what the scans of this session saw (a session runs from the
                        first scan to the next report, which compares against it) and backups. It
                        ignores itself, so git never lists it. UNSLOP_NO_STATE=1 writes none of it.
  .unslop.toml          The project's settings. init writes one, every line but one commented out.
  UNSLOP_GODOT, GODOT_BIN  Engine for check, probe and playtest (--binary takes priority).
  UNSLOP_LOOSE_LIMIT    In a folder with no project.godot, how many directory entries scan reads
                        (default 20000) before it stops and says so.

What it cannot do: it reads the GDScript, scenes, resources, shaders and project.godot of Godot 4.
It does not read C#, nodes the game makes while it runs, or names built in strings. It does not
port a Godot 3 project. A class from an addon whose folder is not in the project gets advice, not
an error. It has run on macOS only. A finding marked (likely) or (context) is a lead to read, not a
verdict. scan needs no Godot binary. check, probe and playtest need one.
`;

const ROW = /^ {2}((?:--[a-z-]+(?:, )?)+)(?: <[^>]+>)?\s+(.*)$/;
const OWNERS = /^([a-z]+(?:(?:, | and )[a-z]+)*): /;

/** The lines under a heading, up to the next heading (a line that is not indented). */
function under(lines, heading) {
  const from = lines.indexOf(heading);
  const to = lines.findIndex((l, i) => i > from && l !== '' && !l.startsWith(' '));
  return lines.slice(from + 1, to < 0 ? undefined : to);
}

/**
 * The option rows of the help. `options` are the names the row gives (`--only`, `--rules`), `commands`
 * the commands the row names before its colon, or null when it names none, and `line` the row as written.
 */
export function optionRows(text = HELP) {
  const rows = [];
  for (const line of under(text.split('\n'), 'Options:')) {
    const m = line.match(ROW);
    if (!m) continue;
    const owners = m[2].match(OWNERS);
    rows.push({ line, options: m[1].split(', '), commands: owners ? owners[1].split(/, | and /) : null });
  }
  return rows;
}

const EVERY_COMMAND = EVERYWHERE.map(dashed);

/** Does this row of the help belong to this command? */
function belongs(row, command) {
  if (row.commands) return row.commands.includes(command);
  const takes = optionsOf(command);
  return row.options.some((o) => takes.includes(o) || EVERY_COMMAND.includes(o));
}

/** The command list alone, for the person who ran the tool where there is nothing to scan. */
export function shortHelp() {
  const commands = under(HELP.split('\n'), 'Commands:').filter(Boolean);
  return ['Commands:', ...commands, '', `${invocation()} --help has the examples and every option.`, ''].join('\n');
}

/**
 * The whole help as it is printed here. It names the tool by its name; where this machine runs it by a path
 * (a clone, a skill folder), one line says what stands for the name in the examples, so a reader can copy them.
 */
export function printedHelp(typed = invocation()) {
  return typed === 'unslop-godot' ? HELP : HELP.replace('\n\nExamples:\n', `\nHere, ${typed} stands for unslop-godot.\n\nExamples:\n`);
}

/**
 * The part of the help that one command needs: its own rows, the options it takes and the exit codes.
 * It is cut from the text above, so the words are written once.
 */
export function helpFor(command) {
  const lines = HELP.split('\n');
  const rows = under(lines, 'Commands:').filter((l) => l.startsWith(`  ${command} `) || l === `  ${command}`);
  const options = optionRows().filter((r) => belongs(r, command)).map((r) => r.line);
  return [
    `unslop-godot ${command}`,
    '',
    'Usage:',
    ...rows,
    '',
    'Options:',
    ...options,
    '',
    ...(command === 'playtest' ? [PLAYTEST_STEPS, ''] : []),
    'Exit codes:',
    exitCodes(command),
    '',
    `${invocation()} --help lists every command and option.`,
    '',
  ].join('\n');
}
