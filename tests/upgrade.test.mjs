import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { projectGodot } from './harness.mjs';
import { fakeGodot, lib, runCli, SKILL, withState } from './helpers.mjs';

function game(t, files = {}, version = '4.7') {
  const root = mkdtempSync(join(tmpdir(), 'unslop upgrade-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries({ 'project.godot': projectGodot(version), ...files })) writeFileSync(join(root, name), text);
  return root;
}

const player = `extends LocalBase

class LocalBase:
	extends RefCounted

var ribbon: Trail3D

func update_value(spin: SpinBox) -> void:
	spin.suffix = "m"
	print(typo_for_both())
`;
const compare = (root, ...args) => runCli(['upgrade', root, '--to', '4.8', ...args]);

test('the 4.8 guide examples scan on both releases when added to their intended classes', async (t) => {
  const guide = readFileSync(join(SKILL, 'references', 'godot-4.8.md'), 'utf8');
  const snippets = [...guide.matchAll(/```gdscript\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(snippets.length, 2);
  const root = game(t, {
    'Effect Node.gd': 'extends Node3D\n' + snippets[0] + '\nfunc _register_effect(): pass\nfunc _unregister_effect(): pass\n',
    'Factory.gd': 'extends RefCounted\n' + snippets[1],
  });
  const r = await compare(root, '--json');
  assert.equal(r.code, 0, r.out);
  const doc = JSON.parse(r.out);
  assert.equal(doc.stats.files, 2);
  assert.deepEqual(doc.static, { introduced: [], existing: [], no_longer_reported: [] });
});

test('one project, two independent analyses, no accidental edits or session pollution', async (t) => {
  const root = game(t, { 'inventory.gd': player });
  const result = await withState(() => compare(root, '--json'));
  assert.equal(result.code, 1, result.err);
  const doc = JSON.parse(result.out);
  assert.equal(doc.from.godot, '4.7');
  assert.equal(doc.from.facts, '4.7.2');
  assert.equal(doc.to.godot, '4.8');
  assert.equal(doc.engine, null);
  const rules = (items) => items.map((f) => f.rule);
  assert.deepEqual(rules(doc.static.introduced), ['V017', 'V012']);
  assert.deepEqual(rules(doc.static.existing), ['A001'], 'a version number in the message is irrelevant');
  assert.deepEqual(rules(doc.static.no_longer_reported), ['V010']);
  assert.equal(doc.static.introduced[0].line, 1);
  assert.equal(doc.static.introduced[0].fix.kind, 'manual');
  assert.deepEqual(readdirSync(root).sort(), ['inventory.gd', 'project.godot']);
  assert.equal(readFileSync(join(root, 'inventory.gd'), 'utf8'), player);
  assert.equal(readFileSync(join(root, 'project.godot'), 'utf8'), projectGodot('4.7'));
  const text = (await compare(root)).out;
  assert.match(text, /inventory\.gd:1.*V017/);
  assert.match(text, /Trail3D/);
  assert.doesNotMatch(text, /typo_for_both/);
  assert.match(text, /existing/i);
  assert.match(text, /static/i);
});

test('already on the new version, compare to an explicit earlier baseline and keep the open session', async (t) => {
  const root = game(t, { 'item.gd': 'class_name Trail3D\nextends Node\n' }, '4.8');
  await withState(async () => {
    await runCli(['scan', root]);
    const file = join(root, '.unslop', 'state.json');
    const before = readFileSync(file, 'utf8');
    const r = await compare(root, '--from', '4.7.2', '--json');
    assert.equal(r.code, 1);
    assert.deepEqual(JSON.parse(r.out).static.introduced.map((f) => f.rule), ['T027']);
    assert.equal(readFileSync(file, 'utf8'), before);
  });
});

test('old errors and new advice do not fail by default, both versions honour project exclusions', async (t) => {
  const root = game(t, {
    'value.gd': 'extends SpinBox\nfunc _ready():\n\tsuffix = "m"\n\tbroken()\n',
    'ignored.gd': 'class_name Trail3D\nextends Node\n',
    '.unslop.toml': 'paths_exclude = ["ignored.gd"]\n',
  });
  const r = await compare(root, '--json');
  assert.equal(r.code, 0);
  const doc = JSON.parse(r.out);
  assert.deepEqual(doc.static.introduced.map((f) => f.rule), ['V012']);
  assert.equal(doc.stats.excluded, 1);
  assert.equal(doc.static.existing.length, 1);
  assert.equal((await compare(root, '--fail-on', 'advisory')).code, 1);
  await assert.rejects(compare(root, '--fail-on', 'whatever'), /--fail-on/);
});

test('reports incomplete reads even when there are no new errors', async (t) => {
  const root = game(t, { 'unfinished.gd': 'extends Node\nvar text = "hello\n' });
  const r = await compare(root, '--fail-on', 'never');
  assert.equal(r.code, 1);
  assert.match(r.out, /unfinished.gd:2/);
});

test('an explicit patch zero pins the original stable tag, a minor tracks its latest patch', async (t) => {
  const root = game(t, { '.unslop.toml': 'target = "4.7.0"\n' });
  const r = await runCli(['upgrade', root, '--to', '4.7', '--json']);
  const { from, to } = JSON.parse(r.out);
  assert.equal(from.facts, '4.7');
  assert.equal(from.source, 'unslop.toml');
  assert.equal(to.facts, '4.7.2');
  writeFileSync(join(root, '.unslop.toml'), 'target = "4.7-rc1"\n');
  await assert.rejects(compare(root), /--from/);
  assert.equal((await compare(root, '--from', '4.7')).code, 0);
});

test('refuses to extrapolate, downgrade, compare identical facts or guess a starting version', async (t) => {
  const root = game(t);
  for (const target of ['4.7', '4.1', '4.9', '4.8-rc1', '4.8.99', '4.8oops', '4.80', '3.5']) {
    await assert.rejects(runCli(['upgrade', root, '--to', target]), /--to|facts|newer/);
  }
  await assert.rejects(runCli(['upgrade', root]), /--to/);
  await assert.rejects(compare(root, '--from', '4.4.99'), /--from|facts/);
  await assert.rejects(compare(game(t, { 'project.godot': 'config_version=5\n' })), /--from/);
  await assert.rejects(compare(game(t, { 'project.godot': 'config_version=4\n' }), '--from', '4.7'), /Godot 3/);
  await assert.rejects(compare(game(t, { 'project.godot': 'config_version=5\n[broken\n' }), '--from', '4.7'), /P005/);
});

test('the comparison retains distinct occurrences at the same line and sees severity changes', async () => {
  const { difference } = await lib('engine/upgrade.mjs');
  const same = { rule: 'A001', path: 'a.gd', line: 1, col: 2, severity: 'warning', source: 'static' };
  const again = { ...same, col: 8 };
  const worse = { ...same, severity: 'error' };
  const before = [same, again];
  const after = [worse, again];
  assert.deepEqual(difference(before, after), { introduced: [worse], existing: [again], no_longer_reported: [same] });
});

test('a partial check stops the pair, and a mismatched or prerelease engine cannot start one', async (t) => {
  const { compareEngines } = await lib('engine/upgrade.mjs');
  const { openProject } = await lib('project/project.mjs');
  const root = game(t, { 'a.gd': 'extends Node\n' });
  const sides = ['4.7', '4.8'].map((godot) => ({ project: openProject(root, { godot }) }));
  let runs = 0;
  const check = () => { runs++; return { checked: 0, requested: ['a.gd'], complete: false, notes: ['timed out'] }; };
  const stable = { version: '4.7.2', channel: 'stable' };
  const latest = { version: '4.8', channel: 'stable' };
  for (const binaries of [[latest], [stable, { ...latest, channel: 'rc1' }], [{ ...stable, version: '4.7.1' }, latest]]) {
    await assert.rejects(compareEngines(sides, { binaries, check }), /stable/);
  }
  assert.equal(runs, 0);
  await assert.rejects(compareEngines(sides, { binaries: [stable, latest], check }), /timed out/);
  assert.equal(runs, 1);
  const complete = (name, checked = name) => ({ checked: 1, requested: [name], checkedFiles: [checked], complete: true, findings: [] });
  for (const second of [complete('a.gd', 'other.gd'), complete('other.gd')]) {
    const answers = [complete('a.gd'), second];
    await assert.rejects(compareEngines(sides, { binaries: [stable, latest], check: () => answers.shift() }), /different list/);
  }
  await assert.rejects(compare(root, '--engine=false'), /without a value/);
});

test('both builds load copies, with message differences kept separate from the rules', { skip: process.platform === 'win32' }, async (t) => {
  const root = game(t, {
    'test.gd': 'extends Node\n',
    'Start Game.gd': 'extends Node\n',
    'project.godot': projectGodot('4.7') + '\n[autoload]\nGame="*res://test.gd"\n',
  });
  const { compareEngines } = await lib('engine/upgrade.mjs');
  const { openProject } = await lib('project/project.mjs');
  const sides = ['4.7', '4.8'].map((godot) => ({ project: openProject(root, { godot }) }));
  const binDir = mkdtempSync(join(tmpdir(), 'unslop-compare-engines-'));
  t.after(() => rmSync(binDir, { recursive: true, force: true }));
  const binaries = ['4.7.2', '4.8'].map((version) => {
    const dir = join(binDir, version);
    mkdirSync(dir);
    const msg = (text) => `SCRIPT ERROR: Parse Error: ${text}\n          at: GDScript::reload (res://test.gd:1)\n`;
    const noise = 'SCRIPT ERROR: Compile Error: Identifier not found: Game\n          at: GDScript::reload (res://Start Game.gd:2)\n@@UNSLOP_UNLOADED@@ res://Start Game.gd\n';
    const path = fakeGodot(dir, { version: version + '.stable.official.abc', output: msg('same') + msg(version) + noise });
    return { path, channel: 'stable', version };
  });
  const diff = await compareEngines(sides, { binaries });
  for (const run of [diff.from, diff.to]) {
    assert.equal(run.checked, 2);
    assert.deepEqual(run.unloaded, ['Start Game.gd']);
    assert.match(run.suppressed[0].reason, /autoload/);
  }
  assert.deepEqual(diff.introduced.map((f) => f.message), ['4.8']);
  assert.deepEqual(diff.no_longer_reported.map((f) => f.message), ['4.7.2']);
  assert.deepEqual(diff.existing.map((f) => f.message), ['same']);
  assert.equal(existsSync(join(root, '.godot')), false);
  assert.equal(existsSync(join(root, '.unslop')), false);
});

test('Jolt extension settings from the Godot 4.3 physics demo predate built-in Jolt', async (t) => {
  const root = game(t, { 'project.godot': projectGodot('4.3') + '\n[physics]\njolt_physics_3d/limits/max_bodies=20480\n' });
  assert.deepEqual(JSON.parse((await compare(root, '--json')).out).static.no_longer_reported, []);
});
