// How the tool answers a person at a terminal: long text wrapped under its first word (and left whole
// in a pipe), a mistyped command named in one line, a refusal before any diff, a folder of Godot
// projects named instead of scanned as loose files, and a mistyped name matched to the real one.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { projectGodot } from './harness.mjs';
import { lib, runCli } from './helpers.mjs';

const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
const { formatText, terminalWidth } = await lib('cli/format.mjs');
const { nearest } = await lib('util/distance.mjs');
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
  for (const [argv, options] of [[['scan', root, '--preview', '--no-color'], {}], [['--no-color'], { cwd: root }]]) {
    const r = await runCli(argv, options);
    const lines = r.out.trimEnd().split('\n');
    assert.match(lines.at(-1), /^To make these \d+ changes and keep a copy of every file first: .* fix --backup$/, `${argv.join(' ')}: the last line is the next step`);
    assert.match(r.out, /would change this \(nothing is written\):\n\n/, 'the diff comes before it');
  }
  const shortRun = await runCli(['scan', root, '--preview', '--short']);
  assert.doesNotMatch(shortRun.out, /fix --backup/, '--short is the findings and nothing else');
  const nothing = make({ 'project.godot': projectGodot('4.3'), 'player.gd': 'extends Node\n' });
  assert.doesNotMatch((await runCli(['scan', nothing, '--preview', '--no-color'])).out, /fix --backup/, 'no safe fix, no line about making one');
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
  assert.match(typo.err, /^unslop-godot: no command called "scna"\. Did you mean scan\? Run unslop-godot --help to list them\.\n$/);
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

test('the bare tool outside a project says so before it prints the help', async () => {
  const empty = await runCli([], { cwd: make({ 'readme.txt': '' }) });
  assert.equal(empty.code, 0);
  assert.match(empty.out, /^No project\.godot at or above .*\. Run this in a Godot project folder, or name one: .* scan <path>\n\nunslop-godot \d/);
  const projects = make({ 'one/project.godot': projectGodot('4.3'), 'one/a.gd': SLOP });
  const below = await runCli([], { cwd: projects });
  assert.match(below.out, /^No project\.godot at or above .*, but a Godot project is below it: one\. Run it on one: .* scan one\n\nunslop-godot \d/);
  assert.match(below.out, /Commands:/, 'and then the help');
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
