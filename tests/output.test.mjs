// How the tool answers a person at a terminal: long text wrapped under its first word (and left whole
// in a pipe), a mistyped command named in one line, a refusal before any diff, a folder of Godot
// projects named instead of scanned as loose files, and a mistyped name matched to the real one.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { projectGodot } from './harness.mjs';
import { lib, runCli } from './helpers.mjs';

const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
const { formatText, terminalWidth } = await lib('cli/format.mjs');
const { invocation, nextCommand, typedPath } = await lib('cli/context.mjs');
const { parseArgs } = await lib('cli/args.mjs');
const { SPECS } = await lib('cli/specs.mjs');
const { nearest } = await lib('util/distance.mjs');
const { forTerminal, printable } = await lib('util/printable.mjs');
await lib('rules/index.mjs');

const SLOP = 'extends KinematicBody2D\n\nexport var hp = 3\n\nfunc _ready():\n\tprint(hp)\n';

const roots = [];
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

function make(files) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-output-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return root;
}

const squeeze = (text) => text.replace(/· \d+ ms/g, '').replace(/\s+/g, ' ').trim(); // the time a scan took is the one thing that differs between two runs

/** What the command line prints for an Error a command throws: the bin prints `unslop-godot: <message>` and exits 2. */
async function run(argv, options) {
  try {
    return await runCli(argv, options);
  } catch (e) {
    return { code: 2, out: '', err: `unslop-godot: ${e.message}\n` };
  }
}

test('the bare run in a project, and scan --preview, end on the command that makes the safe fixes', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP });
  // Named a folder, the line names it: typed where it was printed, it acts on that folder. Run in the folder, it is bare.
  for (const [argv, options, tail] of [[['scan', root, '--preview', '--no-color'], {}, ` ${root}`], [['--no-color'], { cwd: root }, '']]) {
    const r = await runCli(argv, options);
    const lines = r.out.trimEnd().split('\n');
    assert.match(lines.at(-1), /^To make these \d+ changes and keep a copy of every file first: /, `${argv.join(' ')}: the last line is the next step`);
    assert.ok(lines.at(-1).endsWith(` fix --backup${tail}`), `${argv.join(' ')}: ${lines.at(-1)}`);
    assert.match(r.out, /would change this \(nothing is written\):\n\n/, 'the diff comes before it');
  }
  const shortRun = await runCli(['scan', root, '--preview', '--short']);
  assert.doesNotMatch(shortRun.out, /fix --backup/, '--short is the findings and nothing else');
  const nothing = make({ 'project.godot': projectGodot('4.3'), 'player.gd': 'extends Node\n' });
  assert.doesNotMatch((await runCli(['scan', nothing, '--preview', '--no-color'])).out, /fix --backup/, 'no safe fix, no line about making one');
});

test('the commands it prints name the folder and the narrowing it was given, so they act on the same files from anywhere', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP });
  const elsewhere = make({ 'README.md': 'nothing here\n' });

  const scan = await runCli(['scan', root, '--no-color']);
  assert.ok(scan.out.includes(` fix --dry-run ${root} previews the change.\n`), scan.out);
  const narrow = await runCli(['scan', '--project', root, '--rules', 'V001', '--files', 'player.gd', '--godot', '4.2', '--preview', '--no-color']);
  assert.ok(narrow.out.trimEnd().endsWith(` fix --backup ${root} --godot 4.2 --files player.gd --rules V001`), `a command that looked at one rule in one file says so:\n${narrow.out}`);
  const bare = await runCli(['scan', '--no-color'], { cwd: root });
  assert.ok(bare.out.includes(' fix --dry-run previews the change.\n'), 'run in the folder, nothing is added');

  // Typed where it was printed, the undo line puts the file back. This is the line that used to fail from anywhere else.
  const fixed = await runCli(['fix', '--backup', root], { cwd: elsewhere });
  const undo = /Undo: `[^`]* restore (\S+) (\S+)`\./.exec(fixed.out);
  assert.ok(undo, fixed.out);
  assert.equal(undo[2], root);
  assert.notEqual(readFileSync(join(root, 'player.gd'), 'utf8'), SLOP, 'the fix changed the file');
  const back = await runCli(['restore', undo[1], undo[2]], { cwd: elsewhere });
  assert.match(back.out, /^Restored 1 file from /);
  assert.equal(readFileSync(join(root, 'player.gd'), 'utf8'), SLOP, 'the printed line put it back');

  const here = await runCli(['fix', '--backup'], { cwd: root });
  assert.match(here.out, /Undo: `[^`]* restore \d{4}-[\w-]+`\./, 'run in the folder, the line is bare');
});

test('pasted commands preserve native directory separators, including inside a quoted path', () => {
  const root = join('Users', 'RUNNER~1', 'Games');
  const game = join(root, 'My Game');
  assert.equal(typedPath(root), root);
  assert.equal(typedPath(game), `"${game}"`);
  assert.equal(nextCommand({ _: [game], opts: {} }, 'fix --backup'), `${invocation()} fix --backup "${game}"`);
  if (process.platform === 'win32') {
    assert.equal(typedPath('C:\\Games\\$demo'), '"C:\\Games\\`$demo"');
    assert.equal(typedPath('\\\\server\\My Game'), '"\\\\server\\My Game"');
  } else {
    assert.equal(typedPath('a\\b'), '"a\\\\b"');
  }
});

test('every command it writes parses under the options of that command, quotes a path with a space, and leaves out what the next command does not take', () => {
  const loaded = { _: ['/tmp/my game/$HOME'], opts: { godot: '4.3', files: ['a b.gd', 'c.gd'], only: ['V001'], rules: ['V002'], skip: ['V003'], workspace: '/tmp/ws', limit: '5' } };
  const words = (line) => [...line.slice(invocation().length + 1).matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((m) => m[1]?.replace(/\\(.)/g, '$1') ?? m[2]);
  for (const next of ['scan', 'fix', 'fix --dry-run', 'fix --backup', 'restore 2026-12-02T10-00-00-000Z', 'check', 'probe', 'report', 'version', 'init']) {
    const line = nextCommand(loaded, next);
    assert.ok(line.startsWith(`${invocation()} ${next} `), line);
    const [command, ...rest] = words(line);
    assert.doesNotThrow(() => parseArgs(rest, SPECS[command]), `${line} is refused by ${command}`);
    assert.ok(words(line).includes('/tmp/my game/$HOME'), `${line} names the folder as one word`);
  }
  assert.ok(nextCommand(loaded, 'fix --dry-run').endsWith(' fix --dry-run "/tmp/my game/\\$HOME" --godot 4.3 --files "a b.gd,c.gd" --only V001 --rules V002 --skip V003'));
  assert.ok(nextCommand(loaded, 'report').endsWith(' report "/tmp/my game/\\$HOME" --godot 4.3'), 'report takes --godot and a path, and no list of files');
  assert.ok(nextCommand(loaded, 'restore 2026-12-02T10-00-00-000Z').endsWith(' restore 2026-12-02T10-00-00-000Z "/tmp/my game/\\$HOME"'), 'a restore takes the folder only');
  assert.ok(nextCommand(loaded, 'init').endsWith(' init "/tmp/my game/\\$HOME" --workspace /tmp/ws'));
  assert.ok(nextCommand({ _: [], opts: {} }, 'scan').endsWith(' scan'), 'nothing named, nothing added');
  assert.ok(nextCommand({ _: [], opts: { project: '/p' } }, 'scan').endsWith(' scan /p'), '--project names the folder the same way');
  assert.equal(nextCommand({ _: [], opts: { godot: true, files: [] } }, 'fix'), `${invocation()} fix`, 'an option with no value is not carried');
});

test('the closing sentences point at a fix line only for the findings that have one: an advisory is one line without it', async () => {
  const advice = 'extends Node\n\nfunc _ready():\n\tprint(Input.query_touchpad_calibration(0))\n\tprint(Input.query_touchpad_calibration(1))\n';
  const only = await runCli(['scan', make({ 'project.godot': projectGodot('4.9'), 'a.gd': advice }), '--no-color']);
  assert.match(only.out, /^Advisories \(2\)$/m, 'one name for them: the heading, the count and the legend all say advisories');
  assert.match(only.out, /\(2 advisories\)/);
  assert.doesNotMatch(only.out, /need a look first|needs a look first|need you to decide|fix line/, `nothing on screen has a fix line to point at:\n${only.out}`);

  const mixed = make({ 'project.godot': projectGodot('4.9'), 'a.gd': advice, 'b.gd': 'extends Node2D\n\nfunc _process(delta):\n\tposition.x += 5\n' });
  const both = await runCli(['scan', mixed, '--no-color']);
  assert.match(both.out, /\(1 warning, 2 advisories\)/);
  assert.match(both.out.trimEnd().split('\n').at(-1), /^1 \[review\] is made by fix --tier review, and changes what the code does\. .* fix --dry-run --tier review .* shows it first\.$/, `the advisories are not counted:\n${both.out}`);
  assert.doesNotMatch(both.out, /\[manual\]/, 'a note has no fix line, so it is not a [manual] either');
});

test('a command with a dollar sign in the folder stays whole in the closing sentence', () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP });
  const result = scanProject(openProject(root), {});
  const line = 'tool fix --dry-run "/tmp/a\\$&b $\'c"';
  for (const width of [null, 60]) {
    const text = formatText(result, { targetLabel: '4.3', targetNote: '', cmd: (w) => `tool ${w} "/tmp/a\\$&b $'c"` }, { width });
    assert.ok(text.replace(/\s+/g, ' ').includes(`${line} previews the change.`), `${width}: ${text}`);
  }
});

test('a long sheet opens with the totals, a line for each kind of fix and the next step; a short one starts with its first finding', async () => {
  const six = make({ 'project.godot': projectGodot('4.3'), ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`s${i}.gd`, SLOP])) });
  const long = (await runCli(['scan', six, '--no-color'])).out.split('\n');
  assert.match(long[0], /^Checking against Godot 4\.3 /);
  assert.equal(long[2], '12 findings (12 errors) in 6 scripts.', 'the totals come before the first finding');
  assert.match(long[3], /^ {2}12 {2}fix \[auto\] {2}`fix` makes these on its own, and each is safe$/, 'the label the sheet uses is explained where the sheet begins');
  assert.ok(long[4].startsWith(`To see the safe fixes as a diff before they are made: ${invocation()} fix --dry-run `), long[4]);
  assert.equal(long[6], 's0.gd', 'then the sheet');

  const preview = (await runCli(['scan', six, '--no-color', '--preview'])).out.split('\n');
  assert.ok(preview[3].startsWith('  12  fix [auto]'));
  assert.match(preview[4], /^The safe fixes are shown as a diff after the sheet\. To make them and keep a copy of every file first: .* fix --backup /, 'with --preview the head names the next step of that run');

  const one = (await runCli(['scan', make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP }), '--no-color'])).out.split('\n');
  assert.equal(one[2], 'player.gd', 'a sheet that fits on a screen has no head: its first finding is already on screen');
  assert.doesNotMatch(one.join('\n'), /makes these on its own, and each is safe\n/, 'and says what the labels mean once, at the end, as before');
  const short = (await runCli(['scan', six, '--short'])).out;
  assert.doesNotMatch(short, /safe to apply on their own|makes these on its own|Checking against/, '--short is the findings and nothing else');
});

test('the head names every kind of fix that the sheet has, with the words the sheet uses', async () => {
  const mixed = make({
    'project.godot': projectGodot('4.9'),
    'a.gd': 'extends Node\n\nfunc _ready():\n\tprint(Input.query_touchpad_calibration(0))\n',
    'b.gd': 'extends Node2D\n\nfunc _process(delta):\n\tposition.x += 5\n',
    'c.gd': 'extends KinematicBody2D\n\nfunc _ready():\n\treturn Input.is_action_pressed("fire")\n',
    ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`s${i}.gd`, SLOP])),
  });
  const text = (await runCli(['scan', mixed, '--no-color'])).out;
  const head = text.slice(0, text.indexOf('\n\n', text.indexOf('To see the safe fixes')));
  assert.match(head, /fix \[auto\] +`fix` makes these on its own, and each is safe/);
  assert.match(head, /fix \[review\] +`fix --tier review` makes these\. They change what the code does: read each diff/);
  assert.match(head, /fix \[manual\] +no patch: you make the change, and the fix line says how/);
  assert.match(head, /\d+ +advisories +notes with no fix, listed last/);
  assert.match(text, /^Advisories \(1\)$/m, 'the heading says the word the legend and the count say');
  assert.doesNotMatch(text, /Worth knowing/);
  const foot = text.trimEnd().split('\n');
  assert.match(foot.at(-3), /^\d+ fixes \[auto\] are safe to apply on their own\. .* previews the change\.$/);
  assert.match(foot.at(-2), /^\d+ more \[review\] (is|are) made by fix --tier review, and changes? what the code does\. .* shows (it|them) first\.$/);
  assert.match(foot.at(-1), /^\d+ \[manual\] (has|have) no patch: the fix line says how to make the change yourself\.$/);
});

test('at a narrow width the code line under a finding and the summary wrap too, and no word moves', () => {
  const src = 'extends Control\n\nfunc _ready():\n\t$Label.add_color_override("font_color", Color(1.0, 0.0, 0.0, 1.0)) # a trailing comment that makes this line much longer than any narrow terminal\n';
  const root = make({ 'project.godot': projectGodot('4.3'), 'ui.gd': src });
  const result = scanProject(openProject(root), {});
  const ctx = { targetLabel: '4.3', targetNote: '', command: 'unslop-godot', cmd: (w) => `unslop-godot ${w}` };
  const wide = formatText(result, ctx, {});
  assert.ok(wide.split('\n').some((l) => l.length > 100 && l.includes('add_color_override')), 'the code line is long to begin with');
  const narrow = formatText(result, ctx, { width: 60 });
  for (const line of narrow.split('\n')) assert.ok(line.length <= 60, `${line.length} columns: ${line}`);
  assert.equal(squeeze(narrow), squeeze(wide), 'wrapping moves no word');
  const summary = narrow.split('\n').filter((l) => /^(unslop-godot ·|\s*\d+ scripts?\b|· )/.test(l));
  assert.ok(summary.length >= 1);
});

test('at a narrow width a call chain wider than a row breaks after a dot or a bracket, and the rows put together are the code', () => {
  const src = 'extends CharacterBody2D\n\nfunc _physics_process(delta):\n\tvelocity.y += 9.8 * delta\n';
  const root = make({ 'project.godot': projectGodot('4.3'), 'body.gd': src });
  const result = scanProject(openProject(root), {});
  const ctx = { targetLabel: '4.3', targetNote: '', command: 'unslop-godot', cmd: (w) => `unslop-godot ${w}` };
  const chain = 'ProjectSettings.get_setting("physics/2d/default_gravity")';
  const wide = formatText(result, ctx, {});
  assert.ok(wide.includes(chain), 'the fix names the project gravity by this call');
  assert.ok(wide.split('\n').some((l) => l.includes(chain) && !l.includes('  ' + chain)), 'one line of the plain sheet holds the whole call');
  const narrow = formatText(result, ctx, { width: 60 });
  const rows = narrow.split('\n');
  for (const row of rows) assert.ok(row.length <= 60, `${row.length} columns: ${row}`);
  assert.equal(narrow.replace(/· \d+ ms/, '').replace(/\s+/g, ''), wide.replace(/· \d+ ms/, '').replace(/\s+/g, ''), 'nothing is lost: the rows of the call put together are the call');
  const first = rows.findIndex((l) => l.includes('ProjectSettings'));
  assert.ok(first >= 0 && !rows[first].includes(chain), 'the call did not fit a row, so it is on more than one');
  assert.match(rows[first], /[.(/,]$/, 'the first row of the call ends at a dot or a bracket');
  assert.match(rows[first + 1], /^ {24}\S/, 'and the rest of it lines up under the message');
});

test('a fix that has no review-tier fix beside it says nothing about the tier', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP });
  const r = await runCli(['fix', root, '--dry-run', '--no-color']);
  assert.match(r.out, /^Dry run: 2 fixes in 1 file would change\./m);
  assert.doesNotMatch(r.out, /Safe fixes only|--tier review/);
});

test('a project with C# or a GDExtension says that a clean scan covers less; addons and build folders are not counted', async () => {
  const root = make({
    'project.godot': projectGodot('4.3'),
    'player.gd': 'extends Node\n',
    'Game.cs': 'public partial class Game {}\n',
    'src/Enemy.cs': 'public partial class Enemy {}\n',
    'obj/Debug/AssemblyInfo.cs': '// generated\n',
    'addons/tool/Plugin.cs': 'public class Plugin {}\n',
  });
  const text = await runCli(['scan', root, '--no-color']);
  assert.match(text.out, /\n2 C# files are in this project\. The scan reads GDScript, scenes and shaders, not C# or native code, so a clean scan covers less\.\n?/);
  const json = JSON.parse((await runCli(['scan', root, '--json'])).out);
  assert.deepEqual([json.stats.csharp, json.stats.gdextension], [2, 0]);
  writeFileSync(join(root, 'native.gdextension'), '[configuration]\n');
  assert.match((await runCli(['scan', root, '--no-color'])).out, /\n2 C# files and 1 GDExtension file are in this project\./);
  const gd = make({ 'project.godot': projectGodot('4.3'), 'player.gd': 'extends Node\n' });
  assert.doesNotMatch((await runCli(['scan', gd, '--no-color'])).out, /C# file|GDExtension file/, 'a GDScript project gets no such sentence');
  assert.doesNotMatch((await runCli(['scan', root, '--short'])).out, /C# file/, '--short is the findings and nothing else');
});

test('a link to code outside the project is named, because the scan does not follow it; a link to code inside it is not', async (t) => {
  if (process.platform === 'win32') return t.skip('a link needs a privilege on Windows');
  const outside = make({ 'bad.gd': SLOP, 'shared/also.gd': SLOP, 'notes.txt': 'not code\n' });
  const root = make({ 'project.godot': projectGodot('4.3'), 'real.gd': 'extends Node\n' });
  symlinkSync(join(outside, 'bad.gd'), join(root, 'linked.gd'));
  symlinkSync(join(outside, 'shared'), join(root, 'shared'));
  symlinkSync(join(root, 'real.gd'), join(root, 'alias.gd')); // inside: the real file is scanned
  symlinkSync(join(outside, 'notes.txt'), join(root, 'notes.txt')); // not a script, a scene or a shader
  symlinkSync(join(outside, 'missing.gd'), join(root, 'dangling.gd')); // leads nowhere: nothing is unread
  const text = await runCli(['scan', root, '--no-color']);
  assert.match(text.out, /\n2 symbolic links in this project \(linked\.gd, shared\/\) lead outside it\. The scan does not follow links, so what they lead to was not read, and a clean scan covers less\. Copy the code into the project to scan it\.\n?/);
  assert.match(text.out, /1 script ·/, 'only the real script was read');
  const json = JSON.parse((await runCli(['scan', root, '--json'])).out);
  assert.deepEqual(json.stats.symlinks, ['linked.gd', 'shared/']);
  const one = make({ 'project.godot': projectGodot('4.3'), 'real.gd': 'extends Node\n' });
  symlinkSync(join(outside, 'bad.gd'), join(one, 'linked.gd'));
  assert.match((await runCli(['scan', one, '--no-color'])).out, /\nA symbolic link in this project \(linked\.gd\) leads outside it\. The scan does not follow links, so what it leads to was not read, and a clean scan covers less\./);
  const plain = make({ 'project.godot': projectGodot('4.3'), 'real.gd': 'extends Node\n' });
  assert.doesNotMatch((await runCli(['scan', plain, '--no-color'])).out, /symbolic link/, 'a project with no links gets no such sentence');
  assert.deepEqual(JSON.parse((await runCli(['scan', plain, '--json'])).out).stats.symlinks, []);
});

test('a byte order mark at the start of a file is no column: the same line says the same column with it and without it', async () => {
  const text = 'extends KinematicBody2D\n\nvar speed = 200\n';
  const plain = make({ 'project.godot': projectGodot('4.3'), 'a.gd': text });
  const marked = make({ 'project.godot': projectGodot('4.3'), 'a.gd': `\uFEFF${text}` });
  const where = async (root) => JSON.parse((await runCli(['scan', root, '--json'])).out).findings.map((f) => `${f.rule}@${f.line}:${f.col}`);
  const a = await where(plain);
  assert.ok(a.includes('V001@1:9'), a.join(' '));
  assert.deepEqual(await where(marked), a);
});

test('a control character in a scanned file is shown by name, so the file cannot act on the terminal that prints the finding', async () => {
  const line = '\tvar x = yield(get_tree(), "idle_frame") # \u001b]52;c;ZWNobyBoaQ==\u0007 \u001b[31mred\u001b[0m\u0000 \u202e\r';
  const root = make({ 'project.godot': projectGodot('4.3'), 'a.gd': `extends Node\n\nfunc _ready():\n${line}\n` });
  const piped = await runCli(['scan', root, '--no-color']);
  assert.match(piped.out, /V002/);
  assert.doesNotMatch(piped.out, /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202e]/, 'no control character reaches the output');
  assert.match(piped.out, /# ␛\]52;c;ZWNobyBoaQ==␇ ␛\[31mred␛\[0m␀ <U\+202E>/);
  const json = JSON.parse((await runCli(['scan', root, '--json'])).out);
  assert.match(json.findings.find((f) => f.rule === 'V002').evidence, /^var x = yield\(get_tree\(\), "idle_frame"\) # ␛\]52/);
  // What is shown on a terminal keeps the colours the tool paints and names everything else.
  assert.equal(forTerminal('\u001b[1mbold\u001b[0m a\tb\r\nc \u001b]0;title\u0007 \u001b[2J \rx \u009b'), '\u001b[1mbold\u001b[0m a\tb\r\nc ␛]0;title␇ ␛[2J ␍x <U+009B>');
  assert.equal(printable('a\tb\nc\u007f'), 'a\tb\nc␡');
});

test('on a terminal a long text wraps under its first word, and only the spaces between words change', () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP });
  const project = openProject(root);
  const result = scanProject(project, {});
  assert.ok(result.findings.length >= 2);
  const ctx = { targetLabel: '4.3', targetNote: '(from project.godot)', command: 'unslop-godot' };
  const plain = formatText(result, ctx, {});
  const wrapped = formatText(result, ctx, { width: 60 });
  assert.equal(squeeze(wrapped), squeeze(plain), 'wrapping moves no word');
  const plainLines = new Set(plain.split('\n'));
  const wrappedLines = wrapped.split('\n');
  assert.ok(wrappedLines.length > plain.split('\n').length, 'something was long enough to wrap');
  for (const line of wrappedLines) {
    if (line.length > 60) assert.ok(plainLines.has(line), `only a line of code may run past the width: ${line}`);
  }
  const first = wrappedLines.findIndex((l) => /^ {2}\d+:\d+ +(error|warning) /.test(l));
  assert.match(wrappedLines[first + 1], /^ {24}\S/, 'the second row of a message lines up under its first word');

  // The lines after the summary are the ones a beginner types next: they wrap too, and the command stays on one row.
  const footer = wrappedLines.slice(wrappedLines.findIndex((l) => l.startsWith('unslop-godot ·')) + 1);
  assert.ok(footer.length >= 2, 'a footer to wrap');
  assert.ok(footer.every((l) => l.length <= 60), `the footer wraps: ${footer.join(' | ')}`);
  assert.ok(footer.some((l) => l.includes('unslop-godot fix --dry-run')), 'the command is not split over two rows');

  const long = { ...ctx, targetNote: '(no project.godot here and no --godot: the newest Godot; pass --godot 4.3 if the code is for that version)', scopeNote: 'Left out: one, two and three more, each a Godot project of its own. To scan one: unslop-godot scan one' };
  const heading = formatText(result, long, { width: 60 }).split('\n').slice(0, formatText(result, long, { width: 60 }).split('\n').indexOf(''));
  assert.ok(heading.length > 3 && heading.every((l) => l.length <= 60), `the heading wraps: ${heading.join(' | ')}`);
  assert.equal(squeeze(formatText(result, long, { width: 60 })), squeeze(formatText(result, long, {})), 'and no word moves');
});

test('without a terminal every text stays on one line, so grep and diff see whole sentences', () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP });
  const result = scanProject(openProject(root), {});
  const ctx = { targetLabel: '4.3', targetNote: '', command: 'unslop-godot' };
  const lines = formatText(result, ctx, {}).split('\n');
  for (const f of result.findings.filter((x) => x.severity !== 'advisory')) {
    assert.ok(lines.some((l) => l.includes(f.message)), `${f.id}: the message is on one line`);
    if (f.fix?.note) assert.ok(lines.some((l) => l.includes(f.fix.note)), `${f.id}: the fix is on one line`);
  }
  const noColor = formatText(result, ctx, { width: 80 });
  assert.doesNotMatch(noColor, /\u001b\[/, 'no colour codes unless they were asked for');
});

test('--width wraps in a pipe too, and refuses a width that cannot work', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP });
  const plain = (await runCli(['scan', root])).out;
  const wide = (await runCli(['scan', root, '--width', '70'])).out;
  assert.equal(squeeze(wide), squeeze(plain), 'only the spaces between words change');
  assert.ok(wide.split('\n').length > plain.split('\n').length);
  const never = (await runCli(['scan', root, '--width', '0'])).out;
  assert.equal(never.split('\n').length, plain.split('\n').length, '0 is no wrapping');
  for (const bad of ['10', '500', 'wide', '70.5']) {
    await assert.rejects(runCli(['scan', root, '--width', bad]), /--width takes a number of columns from 60 to 400, or 0 for no wrapping/, bad);
  }
});

test('the width is the terminal\'s, within reason, and none for a pipe or a file', () => {
  assert.equal(terminalWidth({ isTTY: true, columns: 200 }), 120);
  assert.equal(terminalWidth({ isTTY: true, columns: 90 }), 90);
  assert.equal(terminalWidth({ isTTY: true, columns: 40 }), 60);
  assert.equal(terminalWidth({ isTTY: false, columns: 100 }), null);
  assert.equal(terminalWidth({ isTTY: true }), null);
  assert.equal(terminalWidth({}), null);
});

test('a mistyped command is answered in one line that names the nearest one', async () => {
  const typo = await runCli(['scna']);
  assert.equal(typo.code, 2);
  assert.equal(typo.out, '');
  assert.equal(typo.err.trim().split('\n').length, 1, typo.err);
  assert.equal(typo.err, `unslop-godot: no command called "scna". Did you mean scan? Run ${invocation()} --help to list them.\n`, 'the command to type is the one that runs here');
  assert.match((await runCli(['Explian'])).err, /Did you mean explain\?/);
  const far = await runCli(['frobnicate']);
  assert.equal(far.code, 2);
  assert.doesNotMatch(far.err, /Did you mean/);
  assert.match((await runCli(['constructor'])).err, /no command called "constructor"/, 'a name that every object has is not a command');
});

test('the help opens with examples, and every example is a command that exists', async () => {
  const help = (await runCli(['--help'])).out;
  const at = help.indexOf('Examples:\n');
  assert.ok(at > 0 && at < help.indexOf('Commands:\n'), 'the examples come before the list of commands');
  const block = help.slice(at, help.indexOf('Commands:\n')).split('\n').slice(1).filter((l) => l.trim());
  assert.ok(block.length >= 5, 'a handful of examples');
  const commands = new Set(help.slice(help.indexOf('Commands:\n')).split('\n').map((l) => l.match(/^ {2}([a-z]+)\b/)?.[1]).filter(Boolean));
  for (const line of block) {
    const m = line.match(/^ {2}unslop-godot(?: ([a-z]+))?/);
    assert.ok(m, line);
    if (m[1]) assert.ok(commands.has(m[1]), `${m[1]} is in the list of commands`);
  }
});

test('fix that refuses says so first, and prints no diff of a change it did not make', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'player.gd': SLOP });
  const refused = await runCli(['fix'], { cwd: root });
  assert.equal(refused.code, 2);
  assert.equal(refused.out, '', 'nothing on standard output: no diff that reads as if it was applied');
  assert.match(refused.err, /^Nothing was written\. /);
  assert.match(refused.err, /--backup/);
  assert.match(refused.err, /\nTo see the change first: .* fix --dry-run\n$/);
  const dry = await runCli(['fix', '--dry-run'], { cwd: root });
  assert.equal(dry.code, 0);
  assert.match(dry.out, /^player\.gd/m, 'the dry run is where the diff is');
  assert.match(dry.out, /Dry run: .* Nothing was written\./);
});

test('fix says what it uncovered: a mistake the old base class hid is named, in text and in JSON', async () => {
  const hidden = { 'project.godot': projectGodot('4.3'), 'a.gd': 'extends KinematicBody2D\n\nvar velocity = Vector2.ZERO\n' };
  const dry = await runCli(['fix', '--dry-run'], { cwd: make(hidden) });
  assert.match(dry.out, /^Dry run: 1 fix in 1 file would change\. Nothing was written\.\nThese fixes would uncover 1 more error that the old code hides: T009 at a\.gd:3\.$/m);
  const written = await runCli(['fix', '--allow-dirty'], { cwd: make(hidden) });
  assert.match(written.out, /^The fixes uncovered 1 more error that the old code hid: T009 at a\.gd:3\.$/m);
  assert.match(written.out, /^1 error still to fix\./m, 'and it is still there to fix');
  const json = JSON.parse((await runCli(['fix', '--dry-run', '--json'], { cwd: make(hidden) })).out);
  assert.deepEqual(json.uncovered, [{ id: 'T009', file: 'a.gd', line: 3, severity: 'error' }]);

  const plain = make({ 'project.godot': projectGodot('4.3'), 'b.gd': 'extends KinematicBody2D\n' });
  const quiet = await runCli(['fix', '--dry-run'], { cwd: plain });
  assert.doesNotMatch(quiet.out, /uncover/, 'nothing new, nothing said');
  assert.deepEqual(JSON.parse((await runCli(['fix', '--dry-run', '--json'], { cwd: plain })).out).uncovered, []);

  const { uncovered } = await lib('fix/apply.mjs');
  const at = (id, file, line) => ({ id, file, line });
  assert.deepEqual(uncovered([at('V002', 'a.gd', 1), at('V002', 'a.gd', 2)], [at('V002', 'a.gd', 1), at('V002', 'a.gd', 2), at('V002', 'a.gd', 9), at('T009', 'a.gd', 4), at('V002', 'b.gd', 1)]),
    [at('V002', 'a.gd', 9), at('T009', 'a.gd', 4), at('V002', 'b.gd', 1)], 'more of a rule in a file, a rule that was not there, a file that had none');
  assert.deepEqual(uncovered([at('V002', 'a.gd', 1)], []), [], 'findings that went away are not new');
});

test('a rule filter that names no rule is refused, with the nearest ID, instead of reading as a clean project', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'a.gd': SLOP });
  const typo = await run(['scan', '--only', 'V9999'], { cwd: root });
  assert.equal(typo.code, 2);
  assert.equal(typo.out, '', 'no scan ran');
  assert.match(typo.err, /^unslop-godot: --only V9999: no rule has that ID\. Run .* rules to list them\.\n$/);
  assert.match((await run(['scan', '--rules', 'v010'], { cwd: root })).err, /--rules v010: no rule has that ID\. Did you mean V010\?/, 'the same ID in the wrong case');
  assert.match((await run(['scan', '--skip', 'V001,Q999'], { cwd: root })).err, /--skip Q999: /, 'the first one that matches nothing is named');
  assert.match((await run(['fix', '--dry-run', '--only', 'V9999'], { cwd: root })).err, /--only V9999: no rule has that ID/, 'fix refuses the same way');
  assert.match((await run(['scan', '--only', 'Z*'], { cwd: root })).err, /--only Z\*: no rule has an ID like that\./);

  const { ruleList } = await lib('rule-index.mjs');
  const planned = ruleList().find((r) => r.status !== 'shipped');
  assert.match((await run(['scan', '--only', planned.id], { cwd: root })).err, new RegExp(`${planned.id} is written down, but no rule scans for it yet \\(${planned.status}\\)`));

  for (const filter of [['--only', 'V*'], ['--only', 'V001'], ['--rules', 'D00?,V001'], ['--skip', 'V0*']]) {
    const ok = await run(['scan', ...filter], { cwd: root });
    assert.notEqual(ok.code, 2, `${filter.join(' ')} is a filter that matches rules: ${ok.err}`);
  }
});

test('a word the command does not take is refused, not ignored; a path or a file that is not there is named', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'a.gd': SLOP, 'b.gd': SLOP });
  const extra = await run(['scan', '.', 'extra'], { cwd: root });
  assert.equal(extra.code, 2);
  assert.equal(extra.err, 'unslop-godot: scan takes one path, not "extra".\n');
  assert.match((await run(['rules', 'extra'])).err, /^unslop-godot: rules takes no arguments, not "extra"\.\n$/);
  assert.match((await run(['backup', '.', 'extra'], { cwd: root })).err, /^unslop-godot: backup takes one path, not "extra"\.\n$/);
  assert.equal(readdirSync(root).includes('.unslop'), false, 'the refused backup made no backup');
  assert.equal((await runCli(['lookup', 'Node2D', 'Node3D'])).code, 0, 'a command that takes a list of names takes several');

  const list = await run(['scan', '--files', 'a.gd', 'c.gd', '--json'], { cwd: root });
  assert.equal(list.code, 2);
  assert.match(list.err, /^unslop-godot: c\.gd is not a file or folder\. Write a list as one value, with commas: --files a,b\.\n$/);
  const both = await run(['scan', '--files', 'a.gd', 'b.gd', '--json'], { cwd: root });
  assert.equal(both.code, 2, 'b.gd is a file, so it is taken for the path: the two ways of naming files are not mixed');
  assert.match(both.err, /^unslop-godot: b\.gd and --files both name files\. Use one: the path, or --files with a comma separated list/);
  assert.equal((await run(['scan', '--files', 'a.gd,b.gd', '--json'], { cwd: root })).code, 1, 'one comma separated value is the way');
  assert.match((await run(['scan', 'nowhere/c.gd'], { cwd: root })).err, /^unslop-godot: nowhere\/c\.gd is not a file or folder\.\n$/, 'a path under a project that is not there is not the project');

  const missing = await run(['scan', '--files', 'c.gd'], { cwd: root });
  assert.equal(missing.code, 2);
  assert.equal(missing.out, '', 'no scan ran on no file');
  assert.equal(missing.err, 'unslop-godot: --files c.gd: no such file in this project. Did you mean a.gd?\n');
  assert.match((await run(['fix', '--dry-run', '--files', 'zzzzzzzzz.gd'], { cwd: root })).err, /^unslop-godot: --files zzzzzzzzz\.gd: no such file in this project\.\n$/, 'a far name gets no guess');
  assert.match((await run(['scan', '--files', 'sub'], { cwd: make({ 'project.godot': projectGodot('4.3'), 'sub/x.gd': SLOP }) })).err, /--files sub: that is a folder\. Name the files in it\./);
  assert.equal((await run(['scan', '--files', 'res://a.gd', '--short'], { cwd: root })).code, 1, 'res:// and ./ name the same file');
});

test('--files lists the findings in the files it names, and none that a rule reading the whole project finds elsewhere', async () => {
  const root = make({
    'project.godot': 'config_version=5\n\n[application]\nconfig/name="Demo"\nconfig/features=PackedStringArray("4.3")\nrun/main_scene="res://missing.tscn"\n',
    'a.gd': SLOP,
    'b.gd': SLOP,
  });
  const where = (doc) => [...new Set(doc.findings.map((f) => f.path))].sort();
  const all = JSON.parse((await run(['scan', '--json'], { cwd: root })).out);
  assert.deepEqual(where(all), ['a.gd', 'b.gd', 'project.godot'], 'the whole project has the main scene finding and both scripts');
  const one = JSON.parse((await run(['scan', '--files', 'a.gd', '--json'], { cwd: root })).out);
  assert.deepEqual(where(one), ['a.gd'], 'a script that is named is the only file with findings');
  assert.equal(one.stats.files, 1);
  const text = (await run(['scan', '--files', 'a.gd', '--no-color'], { cwd: root })).out;
  assert.match(text, / · 1 script · \d+ findings? /);
  assert.ok(!/^(project\.godot|b\.gd)$/m.test(text), 'no heading for a file that was not named');
  const main = JSON.parse((await run(['scan', '--files', 'project.godot', '--json'], { cwd: root })).out);
  assert.deepEqual(where(main), ['project.godot'], 'the project file named is the one that has its findings');
  const none = await run(['fix', '--dry-run', '--tier', 'review', '--files', 'a.gd', '--no-color'], { cwd: root });
  assert.ok(!/b\.gd/.test(none.out), 'the preview and the scan agree on which files count');
});

test('the bare tool outside a project says so, lists the commands and exits 2 as scan does, without the whole help', async () => {
  const here = make({ 'readme.txt': '' });
  const empty = await run([], { cwd: here });
  assert.equal(empty.code, 2, 'nothing ran, so it is not a success');
  assert.equal(empty.out, '', 'standard output is for what the tool made');
  assert.match(empty.err, /^unslop-godot: no project\.godot at or above .*\. Run this in a Godot project folder, or name one: .* scan <path>\n\nCommands:\n  scan \[path\] /);
  assert.match(empty.err, /\n  explain <ID> .*\n/, 'every command is listed');
  assert.doesNotMatch(empty.err, /Exit codes:|Files and variables:|--min-confidence|Examples:/, 'the commands, not every option of every command');
  assert.ok(empty.err.trimEnd().split('\n').length <= 30, `${empty.err.split('\n').length} lines: the one useful line is not buried`);
  const before = process.cwd();
  process.chdir(here); // the command to type is written from the folder it runs in
  const typed = invocation();
  process.chdir(before);
  assert.ok(empty.err.endsWith(`${typed} --help has the examples and every option.\n`));
  const projects = make({ 'one/project.godot': projectGodot('4.3'), 'one/a.gd': SLOP });
  const below = await run([], { cwd: projects });
  assert.equal(below.code, 2);
  assert.match(below.err, /^unslop-godot: no project\.godot at or above .*, but a Godot project is below it: one\. Run it on one: .* scan one\n\nCommands:/);
});

test('a folder that holds Godot projects is not scanned as loose files: it names them and the command', async () => {
  const projects = make({ 'one/project.godot': projectGodot('4.3'), 'one/a.gd': SLOP, 'two/project.godot': projectGodot('4.2'), 'two/b.gd': SLOP });
  const scan = await run(['scan'], { cwd: projects });
  assert.equal(scan.code, 2);
  assert.equal(scan.out, '');
  assert.match(scan.err, /^unslop-godot: no project\.godot at or above .*, but 2 Godot projects are below it: one, two\. Run it on one: .* scan one\n$/);
  const fix = await run(['fix', '--dry-run'], { cwd: projects });
  assert.match(fix.err, /Run it on one: .* fix one\n$/, 'fix names itself');

  const mixed = make({ 'loose.gd': SLOP, 'game/project.godot': projectGodot('4.3'), 'game/a.gd': SLOP });
  const result = await runCli(['scan'], { cwd: mixed });
  assert.match(result.out, /^Left out: game, each a Godot project of its own\. To scan one: .* scan game$/m);
  assert.match(result.out, /loose\.gd/);
  assert.doesNotMatch(result.out, /game\/a\.gd/, 'the files of the project are not read as loose files');

  const real = await runCli(['scan', join(projects, 'one')]);
  assert.match(real.out, /^Checking against Godot 4\.3 \(from project\.godot\)\./, 'a path that is a project is a project');
});

test('a folder too big to read as loose files is cut short and says so, and a project is never cut', async () => {
  const bulk = {};
  for (let i = 0; i < 100; i++) bulk[`bulk/f${i}.txt`] = '';
  const folder = make({ 'top.gd': SLOP, ...bulk });
  const cut = openProject(folder, { loose: true, looseLimit: 30 });
  assert.equal(cut.truncated, true);
  assert.deepEqual([...cut.scripts.keys()], ['res://top.gd'], 'the file nearest the top is kept; the folder that broke the cap is left unread');

  const whole = openProject(folder, { loose: true, looseLimit: 1000 });
  assert.equal(whole.truncated, false);

  const game = make({ 'project.godot': projectGodot('4.3'), 'a.gd': SLOP, ...bulk });
  const project = openProject(game, { looseLimit: 30 });
  assert.equal(project.truncated, false, 'the cap is for loose files: a project is read whole');
  assert.equal(project.allFiles.length, 102);

  const { looseLimit } = await lib('project/project.mjs');
  const saved = process.env.UNSLOP_LOOSE_LIMIT;
  try {
    delete process.env.UNSLOP_LOOSE_LIMIT;
    assert.equal(looseLimit(), 20000, 'the default');
    process.env.UNSLOP_LOOSE_LIMIT = 'lots';
    assert.equal(looseLimit(), 20000, 'a value that is not a count is ignored');
    process.env.UNSLOP_LOOSE_LIMIT = '300';

    const big = { 'top.gd': SLOP };
    for (let i = 0; i <= 300; i++) big[`deep/${i % 7}/f${i}.txt`] = '';
    const scan = await runCli(['scan'], { cwd: make(big) });
    assert.match(scan.out, /^It stopped after 300 entries, so files may be missing\. Name a smaller folder\.$/m);
    assert.match(scan.out, /top\.gd/, 'what it did read is scanned');

    const nothing = make({ 'readme.txt': '' });
    for (let i = 0; i <= 300; i++) writeFileSync(join(nothing, `f${i}.txt`), '');
    const empty = await run(['scan'], { cwd: nothing });
    assert.equal(empty.code, 2);
    assert.match(empty.err, /^unslop-godot: no project\.godot at or above .*, and no Godot files in the first 300 entries below it\. Name a project folder\.\n$/);

    process.env.UNSLOP_LOOSE_LIMIT = '100000';
    const roomy = await runCli(['scan'], { cwd: make(big) });
    assert.doesNotMatch(roomy.out, /It stopped after/, 'a higher limit reads the whole folder');
  } finally {
    if (saved === undefined) delete process.env.UNSLOP_LOOSE_LIMIT;
    else process.env.UNSLOP_LOOSE_LIMIT = saved;
  }
});

test('lookup of a mistyped bare name offers the member or function that was meant', async () => {
  const slide = await runCli(['lookup', 'move_and_slidee']);
  assert.equal(slide.code, 1);
  assert.match(slide.out, /move_and_slidee is not a class, member, annotation or function in Godot .*\. Did you mean move_and_slide\?/);
  const proc = JSON.parse((await runCli(['lookup', '_proces', '--json'])).out);
  assert.deepEqual(proc.did_you_mean, ['_process']);
  const nothing = await runCli(['lookup', 'xyzzy']);
  assert.doesNotMatch(nothing.out, /Did you mean/, 'a name that is nowhere near anything gets no guess');
  assert.deepEqual(nearest('xyzzy', ['x', 'y', 'xy']), [], 'a one or two letter name is not a match for a long one');
});
