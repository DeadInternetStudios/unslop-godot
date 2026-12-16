// The fixer's promises, checked on code nobody wrote for the fixer.
//
// `tools/fixer-sweep.mjs` runs the real `applyFixes` over every fixture and over the corpus. These
// tests keep its rules honest on small cases: the rail, the snapshot, and the second-run promise.
// The corpus numbers in docs/proofs.md section 9 are checked only when `UNSLOP_CORPUS` is set.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { forbiddenWrites, changedPaths, snapshot, sweepOne, unitsUnder, projectsUnder } from '../tools/fixer-sweep.mjs';
import { readFileSync } from 'node:fs';

test('the rail names a write the fixer must never make', () => {
  assert.deepEqual(forbiddenWrites(['scripts/player.gd', 'scenes/arena.tscn', 'data/loot.tres', 'shaders/flash.gdshader']), []);
  for (const bad of ['project.godot', 'addons/plugin/plugin.gd', '.godot/editor/state', 'icon.png.import', 'player.gd.uid', 'README.md']) {
    assert.deepEqual(forbiddenWrites([bad]), [bad], bad);
  }
});

test('a snapshot sees a rewritten file and ignores the tool own state', () => {
  const dir = mkdtempSync(join(tmpdir(), 'snap-'));
  mkdirSync(join(dir, '.unslop'), { recursive: true });
  writeFileSync(join(dir, 'a.gd'), 'extends Node\n');
  writeFileSync(join(dir, '.unslop', 'state.json'), '{"before": true}');
  const before = snapshot(dir);
  writeFileSync(join(dir, 'a.gd'), 'extends Node2D\n');
  writeFileSync(join(dir, '.unslop', 'state.json'), '{"before": false}');
  assert.deepEqual(changedPaths(before, snapshot(dir)), ['a.gd']);
  rmSync(dir, { recursive: true, force: true });
});

test('a fix runs once, and a second run changes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-'));
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'project.godot'), 'config_version=5\n\n[application]\n\nconfig/name="sweep"\nconfig/features=PackedStringArray("4.3")\n');
  writeFileSync(join(dir, 'scripts', 'hud.gd'), [
    'extends Control',
    '',
    'func _process(delta):',
    '\ttimer -= delta',
    '\tif timer > 0.0:',
    '\t\treturn',
    '\tmodulate = Color(1, 0, 0, 1)',
    '',
  ].join('\n'));
  const seen = sweepOne(dir);
  assert.equal(seen.illegal.length, 0, seen.illegal.join(', '));
  assert.deepEqual(seen.changedAgain, [], 'a second run rewrote a file');
  assert.equal(seen.secondApplied, 0, 'a second run applied a fix');
  assert.equal(seen.newErrors.length, 0, seen.newErrors.map((f) => `${f.id} ${f.file}:${f.line}`).join(', '));
  assert.equal(seen.leftovers.length, 0);
  rmSync(dir, { recursive: true, force: true });
});

test('a folder of rule folders is found, and a rule folder is not mistaken for a project', async () => {
  const units = await unitsUnder(join(process.cwd(), 'tests', 'fixtures', 'rules', 'A001'));
  assert.ok(units.length >= 2, `expected fixtures, got ${units.length}`);
  assert.ok(units.every((u) => u.files && Object.keys(u.files).includes('project.godot')), 'a fixture came without a project');
  const parent = await unitsUnder(join(process.cwd(), 'tests', 'fixtures', 'rules'));
  assert.ok(parent.length > units.length * 10, `expected every rule's fixtures, got ${parent.length}`);
});

test('the sweep never enters addons', (t) => {
  const found = [...projectsUnder(join(process.cwd(), 'examples'))].map((p) => relative(process.cwd(), p).split(sep).join('/'));
  assert.ok(found.includes('examples/slop-arena'), found.join(', '));
  assert.ok(found.every((p) => !p.includes('/addons/')), found.join(', '));

  const dir = mkdtempSync(join(tmpdir(), 'sweep-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const folder of ['game', 'addons/plugin']) {
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, folder, 'project.godot'), 'config_version=5\n');
  }
  assert.deepEqual([...projectsUnder(dir)], [join(dir, 'game')]);
  const before = snapshot(dir);
  writeFileSync(join(dir, 'addons', 'plugin', 'plugin.gd'), 'extends Node\n');
  assert.deepEqual(forbiddenWrites(changedPaths(before, snapshot(dir))), ['addons/plugin/plugin.gd']);
});

test('the numbers in docs/proofs.md section 9 are the numbers the sweep gives', { skip: !process.env.UNSLOP_CORPUS }, async () => {
  const docs = readFileSync(join(process.cwd(), 'docs', 'proofs.md'), 'utf8');
  assert.match(docs, /\| every fixture \(472 folders\) \| 472 \| 375 \| 97 \| 0 \| 0 \| 0 \| 0 \|/);
  assert.match(docs, /\| the corpus \(363 projects\) \| 363 \| 23 \| 16 \| 0 \| 0 \| 0 \| 0 \|/);
});
