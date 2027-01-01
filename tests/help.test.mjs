// The help is one text, and `<command> --help` cuts from it. Two things hold it true: a table of the
// options each command takes (`cli/specs.mjs`, which the parsers use), and these tests. An option a
// command takes is in the help for that command, once. A row that names commands names only commands
// that take the option. No line is wider than a terminal that is not wide.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { lib, runCli } from './helpers.mjs';

for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key]; // this file runs in its own process: no engine is looked for

const { HELP, helpFor, optionRows, printedHelp, shortHelp } = await lib('cli/help.mjs');
const { invocation } = await lib('cli/context.mjs');
const { EVERYWHERE } = await lib('cli/args.mjs');
const { dashed, optionsOf, SPECS } = await lib('cli/specs.mjs');

const COMMANDS = Object.keys(SPECS);
const EVERY = EVERYWHERE.map(dashed);

const dir = mkdtempSync(join(tmpdir(), 'unslop-help-'));
after(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(join(dir, 'project.godot'), 'config_version=5\n\n[application]\nconfig/features=PackedStringArray("4.3")\n');
const SLOP = 'extends Node2D\n\nfunc _ready():\n\tyield(get_tree().create_timer(1.0), "timeout")\n';
writeFileSync(join(dir, 'player.gd'), SLOP);

/** The rows of `helpFor(command)` that give this option. */
const rowsGiving = (command, option) => optionRows(helpFor(command)).filter((r) => r.options.includes(option));

test('every command in the table has a row in the list of commands, and the other way round', () => {
  const rows = HELP.slice(HELP.indexOf('Commands:\n')).split('\n').slice(1);
  const listed = new Set();
  for (const line of rows) {
    if (line && !line.startsWith(' ')) break;
    const m = line.match(/^ {2}([a-z]+)\b/);
    if (m) listed.add(m[1]);
  }
  assert.deepEqual([...listed].sort(), [...COMMANDS].sort());
});

test('an option a command takes is in the help for that command, once', () => {
  for (const command of COMMANDS) {
    for (const option of [...optionsOf(command), ...EVERY]) {
      const given = rowsGiving(command, option);
      assert.equal(given.length, 1, `${command} ${option}: ${given.length} rows in \`${command} --help\``);
    }
  }
});

test('a row that names commands names only commands that take the option', () => {
  for (const row of optionRows()) {
    if (!row.commands) continue;
    for (const command of row.commands) {
      assert.ok(COMMANDS.includes(command), `${row.line.trim()}: ${command} is not a command`);
      for (const option of row.options) assert.ok(optionsOf(command).includes(option), `${row.line.trim()}: ${command} does not take ${option}`);
    }
  }
});

test('the help for a command has the options that command takes and none that it does not', () => {
  for (const command of COMMANDS) {
    const given = new Set(optionRows(helpFor(command)).flatMap((r) => r.options));
    const takes = new Set([...optionsOf(command), ...EVERY]);
    assert.deepEqual([...given].filter((o) => !takes.has(o)), [], `${command} --help lists an option the command refuses`);
    assert.deepEqual([...takes].filter((o) => !given.has(o)), [], `${command} --help leaves out an option the command takes`);
  }
});

test('an option that is taken and not listed is one that answers with a message', async () => {
  for (const command of COMMANDS) {
    const hidden = SPECS[command].hidden ?? [];
    for (const key of hidden) assert.ok(!optionsOf(command).includes(dashed(key)), `${command} ${key}`);
  }
  const r = await runCli(['facts', '--update']);
  assert.equal(r.code, 2);
  assert.match(r.err, /does not download anything/);
  assert.doesNotMatch(helpFor('facts'), /--update/);
});

test('no line of the help is wider than 100 columns', () => {
  for (const [name, text] of [['unslop-godot --help', HELP], ...COMMANDS.map((c) => [`${c} --help`, helpFor(c)])]) {
    const wide = text.split('\n').filter((l) => l.length > 100);
    assert.deepEqual(wide, [], `${name}: ${wide.length} lines are wider than 100 columns`);
  }
});

// The command to type is written from where it runs, so what a run in `dir` prints is what `fn` makes there.
const inDir = (fn) => {
  const before = process.cwd();
  process.chdir(dir);
  try {
    return fn();
  } finally {
    process.chdir(before);
  }
};

test('--help, -h and help <command> print the same, and the command does not run', async () => {
  for (const command of COMMANDS) {
    for (const argv of [[command, '--help'], [command, '-h'], ['help', command], ['--help', command], ['-h', command]]) {
      const r = await runCli(argv, { cwd: dir });
      assert.equal(r.code, 0, `${argv.join(' ')}: ${r.err}`);
      assert.equal(r.out, inDir(() => helpFor(command)), argv.join(' '));
    }
  }
  assert.equal(readFileSync(join(dir, 'player.gd'), 'utf8'), SLOP, 'fix --help changed nothing');
  assert.equal((await runCli(['help'])).out, printedHelp(), 'help alone is the whole help');
  assert.equal(printedHelp('unslop-godot'), HELP, 'where the bin is on the path, nothing is added');
  const unknown = await runCli(['help', 'nonsense']);
  assert.equal(unknown.code, 2, 'a word that is not a command is refused in one line, as anywhere else');
  assert.equal(unknown.out, '');
  assert.match(unknown.err, /^unslop-godot: no command called "nonsense"\./);
});

test('the help for a command opens with its own name, its usage and its options, and ends with the exit codes', () => {
  const text = helpFor('fix');
  assert.match(text, /^unslop-godot fix\n\nUsage:\n {2}fix \[path\] {8}Apply the safe fixes/);
  assert.match(text, /\nOptions:\n {2}--godot <ver>/);
  assert.match(text, /\n {2}--tier <name> {10}fix: auto \(default\) or review/);
  assert.doesNotMatch(text, /--fps|--limit|--changed|--strict/, 'no option of another command');
  assert.doesNotMatch(text, /\n {2}scan \[path\]/, 'no usage row of another command');
  assert.match(text, /\nExit codes:\n {2}0 {2}It ran\.\n {2}2 {2}It could not run, or it refused/);
  assert.doesNotMatch(text, /lookup: a name|scan: a finding/, 'no meaning of exit code 1 that fix does not have');
  assert.ok(text.endsWith(`\n\n${invocation()} --help lists every command and option.\n`), 'the pointer names the command as it is typed here');
});

test('a command that exits 1 for something says what, and one that does not leaves the line out', () => {
  assert.match(helpFor('lookup'), /\n {2}1 {2}lookup: a name it does not know\.\n/);
  assert.match(helpFor('scan'), /\n {2}1 {2}scan: a finding at --fail-on or worse\.\n/);
  assert.doesNotMatch(helpFor('backup'), /\n {2}1 /);
  const all = HELP.slice(HELP.indexOf('Exit codes:'));
  for (const command of ['scan', 'check', 'probe', 'lookup', 'explain']) assert.match(all, new RegExp(`\\n {2,5}(?:1 {2})?${command}: `), `${command} in the whole help`);
});

test('starter and playtest help show how to copy a game, inspect it and run steps', () => {
  const starter = helpFor('new');
  assert.match(starter, /new <folder> +Copy the bundled Raincut game/);
  assert.match(starter, /--dry-run /);
  assert.doesNotMatch(starter, /--project/);

  const playtest = helpFor('playtest');
  assert.match(playtest, /With no steps, it inspects/);
  assert.match(playtest, /--timeout <s> +playtest: seconds per engine run, from 5 to 600 \(default 60\)/);
  for (const example of ['click Draw blade', 'see Hello, world', 'press ui_accept', 'scene res://menu.tscn',
    'paused true', 'wait 30']) {
    assert.ok(playtest.includes(example), example);
  }
  assert.match(playtest, /\n {2}1 {2}playtest: a failed step or a game error\./);
  assert.match(playtest, /\n {2}2 {2}Setup failed or the run was incomplete\./);
});

test('the whole help names the two ways to ask for one command, and an option a command takes by another name', () => {
  assert.match(HELP, /unslop-godot <command> --help/);
  assert.match(HELP, /--only, --rules <ids>/, '--rules is another name for --only, and the row says so');
  for (const alias of ['--only', '--rules']) assert.ok(optionsOf('scan').includes(alias) && optionsOf('fix').includes(alias), alias);
});

test('where the tool runs by a path, the whole help says what stands for its name in the examples, once', () => {
  const typed = 'node "/some folder/unslop.mjs"';
  const text = printedHelp(typed);
  assert.ok(text.includes(`\nHere, ${typed} stands for unslop-godot.\n\nExamples:\n`), 'the line sits between the usage and the examples');
  assert.equal(text.replace(/Here, .* stands for unslop-godot\.\n/, ''), HELP, 'and nothing else changes');
  assert.equal(text.split('stands for unslop-godot').length, 2, 'it is said once');
});

test('the help says what `report` prints, and what the session is that `--keep` leaves open', () => {
  assert.match(HELP, /^ {2}report \[path\] +Markdown summary to hand over: what changed, what needs you, how it was checked$/m);
  assert.match(HELP, /^ {2}--keep +report: keep the session open \(a report ends it by default\)$/m);
  assert.match(HELP.replace(/\s+/g, ' '), /a session runs from the first scan to the next report, which compares against it/, 'the word is explained where the folder it lives in is');
});

test('the short help is the command list and one line that points to the rest', () => {
  const lines = shortHelp().split('\n');
  assert.equal(lines[0], 'Commands:');
  assert.deepEqual([...new Set(lines.slice(1, -3).map((l) => l.match(/^ {2}([a-z]+)\b/)?.[1]).filter(Boolean))].sort(), [...COMMANDS].sort(), 'every command, and nothing else');
  assert.equal(lines.at(-2), `${invocation()} --help has the examples and every option.`);
  assert.ok(lines.length < 30);
  assert.ok(lines.every((l) => l.length <= 100));
});
