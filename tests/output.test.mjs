// How the tool answers a person at a terminal: long text wrapped under its first word (and left whole
// in a pipe), a mistyped command named in one line, a refusal before any diff, a folder of Godot
// projects named instead of scanned as loose files, and a mistyped name matched to the real one.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  assert.match(typo.err, /^unslop-godot: no command called "scna"\. Did you mean scan\? unslop-godot --help lists them\.\n$/);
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
