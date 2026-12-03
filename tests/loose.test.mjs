// Pasted code has no project.godot. `scan` and `fix` still work on it, against the version the
// user names, and leave out what only a real project can answer.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { projectGodot } from './harness.mjs';
import { runCli, withState } from './helpers.mjs';

const dirs = [];
function folder(files) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-loose-'));
  dirs.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const PASTED = [
  'extends KinematicBody2D',
  '',
  'var speed = 200',
  '',
  'func _physics_process(delta):',
  '\tvar f = File.new()',
  '\tmove_and_slide(Vector2.ZERO)',
  '\tif Input.is_action_pressed("jump"):',
  '\t\tGlobal.score += 1',
  '\tvar t = load("res://missing.gd")',
  '',
].join('\n');

const ids = (out) => out.trim().split('\n').filter(Boolean).map((l) => /\b([A-Z]\d{3})\b/.exec(l)?.[1]);

test('a script with no project is checked against the version named', async () => {
  const root = folder({ 'player.gd': PASTED });
  const r = await runCli(['scan', join(root, 'player.gd'), '--godot', '4.3', '--short']);
  assert.equal(r.code, 1, r.err);
  assert.deepEqual(ids(r.out), ['V001', 'V013', 'V005']);
  assert.match(r.out, /`File` is a Godot 3 class/);
});

test('what only the project can answer is left out: actions, autoloads, files that were not pasted', async () => {
  const root = folder({ 'player.gd': PASTED });
  const r = await runCli(['scan', join(root, 'player.gd'), '--godot', '4.3', '--short']);
  for (const id of ['R002', 'R012', 'A001']) assert.ok(!ids(r.out).includes(id), `${id} should stay quiet: ${r.out}`);
});

test('without --godot the report says it used the newest Godot', async () => {
  const root = folder({ 'player.gd': PASTED });
  const r = await runCli(['scan', join(root, 'player.gd'), '--no-color']);
  assert.match(r.out, /^Checking against Godot 4\.\d+(\.\d+)? \(no project\.godot here and no --godot/);
});

test('only the file named is read, not the folder around it', async () => {
  const root = folder({ 'player.gd': PASTED, 'other.gd': 'extends KinematicBody2D\n' });
  const r = await runCli(['scan', join(root, 'player.gd'), '--godot', '4.3', '--short']);
  assert.ok(!r.out.includes('other.gd'), r.out);
});

test('a folder of loose files is read whole', async () => {
  const root = folder({ 'a.gd': 'extends KinematicBody2D\n', 'sub/b.gd': 'extends KinematicBody2D\n' });
  const r = await runCli(['scan', root, '--godot', '4.3', '--short']);
  assert.deepEqual(r.out.trim().split('\n').map((l) => l.split(':')[0]), ['a.gd', 'sub/b.gd']);
});

test('a file named inside a real project scans that file only', async () => {
  const root = folder({ 'project.godot': projectGodot('4.3'), 'a.gd': 'extends KinematicBody2D\n', 'b.gd': 'extends KinematicBody2D\n' });
  const r = await runCli(['scan', join(root, 'a.gd'), '--short']);
  assert.deepEqual(r.out.trim().split('\n').map((l) => l.split(':')[0]), ['a.gd']);
});

test('fix refuses loose files with nothing to undo it, and says what to pass', async () => {
  const root = folder({ 'player.gd': 'extends KinematicBody2D\n' });
  const r = await runCli(['fix', join(root, 'player.gd'), '--godot', '4.3']);
  assert.equal(r.code, 2);
  assert.match(r.err, /--backup/);
  assert.equal(readFileSync(join(root, 'player.gd'), 'utf8'), 'extends KinematicBody2D\n');
});

test('fix --backup saves the one file it changes, not the folder it sits in', async () => {
  const root = folder({ 'player.gd': 'extends KinematicBody2D\n', 'notes/old.gd': 'extends Node\n' });
  const r = await runCli(['fix', join(root, 'player.gd'), '--godot', '4.3', '--backup', '--no-color']);
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(join(root, 'player.gd'), 'utf8'), 'extends CharacterBody2D\n');
  const [stamp] = readdirSync(join(root, '.unslop', 'backups'));
  const saved = join(root, '.unslop', 'backups', stamp, 'files');
  assert.deepEqual(readdirSync(saved), ['player.gd']);
  assert.match(r.out, /Undo: `.*restore /);
});

test('the tool\u2019s own repository is not scanned as loose files', async () => {
  const root = folder({
    'skills/unslop-godot/scripts/unslop.mjs': '#!/usr/bin/env node\n',
    'stray.gd': 'extends KinematicBody2D\n',
  });
  await assert.rejects(runCli(['scan', root, '--godot', '4.3']), /inside the unslop-godot repository itself[\s\S]*examples\/slop-arena/);
});

test('a folder inside the tool\u2019s own repository is refused too, not just its root', async () => {
  const root = folder({
    'skills/unslop-godot/scripts/unslop.mjs': '#!/usr/bin/env node\n',
    'tests/fixtures/bad.gd': 'extends KinematicBody2D\n',
  });
  await assert.rejects(runCli(['scan', join(root, 'tests'), '--godot', '4.3']), /inside the unslop-godot repository itself/);
  await assert.rejects(runCli(['fix', join(root, 'tests'), '--godot', '4.3', '--backup']), /inside the unslop-godot repository itself/);
});

test('a folder with no project and no Godot files is an error, not an empty report', async () => {
  const root = folder({ 'notes.txt': 'hello' });
  await assert.rejects(runCli(['scan', root, '--godot', '4.3']), /no project\.godot.*no Godot files/);
});

test('check still needs a project: the engine loads a project, not a file', async () => {
  const root = folder({ 'player.gd': PASTED });
  await assert.rejects(runCli(['check', join(root, 'player.gd')]), /no project\.godot found/);
});

test('a scan of loose files can be reported on', async () => {
  const root = folder({ 'player.gd': 'extends KinematicBody2D\n' });
  await withState(() => runCli(['scan', root, '--godot', '4.3', '--short']));
  assert.ok(existsSync(join(root, '.unslop', 'state.json')));
});

test('a real project is never read as loose files, even by a command that allows them', async () => {
  const root = folder({
    'project.godot': projectGodot('4.3'),
    'a.gd': 'extends Node\n\nfunc _ready():\n\tvar t = load("res://missing.gd")\n',
  });
  const r = await runCli(['scan', root, '--no-color']);
  assert.match(r.out, /^Checking against Godot 4\.3 \(from project\.godot\)/);
  assert.match(r.out, /R012/);
});
