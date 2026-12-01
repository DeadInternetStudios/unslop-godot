// Y001 reads the layer names a project gives and the shape of a loop; the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const scan = (files, config = '') => withProject({ 'project.godot': `${projectGodot('4.3')}${config}`, ...files }, (project) => scanProject(project, { only: ['Y001'] }).findings);
const body = (text) => `extends Area2D\n\n\nfunc setup() -> void:\n${text.split('\n').map((l) => `\t${l}`).join('\n')}\n`;

const NAMES = (names) => `\n[layer_names]\n\n${Object.entries(names).map(([k, v]) => `${k}="${v}"`).join('\n')}\n`;

test('Y001 says which layers a number really sets', () => {
  const [found] = scan({ 'a.gd': body('collision_layer = 5') });
  assert.match(found.message, /layers 1 and 3, not layer 5/);
  assert.equal(found.confidence, 'medium');
  assert.match(found.fix.note, /0b101/);
  assert.match(found.fix.note, /set_collision_layer_value\(5, true\)/);
});

test('Y001 trusts the project when it names the layers a number sets, and is sure when it names the layer that was meant', () => {
  const all = NAMES({ '2d_physics/layer_1': 'player', '2d_physics/layer_2': 'world' });
  assert.deepEqual(scan({ 'a.gd': body('collision_mask = 3') }, all), [], 'both layers have names: written on purpose');
  const meant = NAMES({ '2d_physics/layer_1': 'player', '2d_physics/layer_3': 'enemy' });
  const [found] = scan({ 'a.gd': body('collision_layer = 3') }, meant);
  assert.equal(found.confidence, 'high');
  assert.match(found.message, /names layer 3 `enemy`/);
});

test('Y001 leaves a number that is every layer up to some layer, a number above 32, and a power of two', () => {
  for (const n of [15, 31, 4, 32, 33, 100, 1048576, 0, 1, 2]) assert.deepEqual(scan({ 'a.gd': body(`collision_layer = ${n}`) }), [], String(n));
  for (const n of [3, 5, 6, 7, 9, 12, 14, 30]) assert.equal(scan({ 'a.gd': body(`collision_layer = ${n}`) }).length, 1, String(n));
});

test('Y001 does not read other spellings, other operators, or a variable of the script with that name', () => {
  assert.deepEqual(scan({ 'a.gd': body('collision_layer = 0b11\ncollision_layer = 0x3\ncollision_layer |= 3\ncollision_layer += 3') }), []);
  const own = scan({ 'a.gd': 'extends Node\n\nvar collision_layer := 0\n\n\nfunc setup() -> void:\n\tcollision_layer = 3\n' });
  assert.deepEqual(own, []);
  const typed = scan({ 'a.gd': 'class_name Mine\nextends Node\n\nvar collision_mask := 0\n', 'b.gd': 'extends Node\n\n\nfunc setup(m: Mine) -> void:\n\tm.collision_mask = 3\n' });
  assert.deepEqual(typed, []);
});

test('Y001 reports a layer number out of range as an error, and the loop that counts from 0 with a fix', () => {
  const [zero] = scan({ 'a.gd': body('set_collision_mask_value(0, true)') });
  assert.equal(zero.severity, 'error');
  assert.match(zero.message, /Collision layer number must be between 1 and 32 inclusive/);
  assert.equal(scan({ 'a.gd': body('set_collision_mask_value(32, true)\nget_collision_layer_value(1)') }).length, 0);
  assert.equal(scan({ 'a.gd': body('get_collision_layer_value(33)') }).length, 1);
  const [loop] = scan({ 'a.gd': body('for i in range(0, 32):\n\tset_collision_mask_value(i, true)') });
  assert.equal(loop.fix.tier, 'review');
  assert.equal(loop.fix.edits[0].text, 'i + 1');
  assert.deepEqual(scan({ 'a.gd': body('for i in range(1, 33):\n\tset_collision_mask_value(i, true)') }), []);
  assert.deepEqual(scan({ 'a.gd': body('for i in range(32):\n\tset_collision_mask_value(i + 1, true)') }), []);
  assert.deepEqual(scan({ 'a.gd': body('for i in some_array:\n\tset_collision_mask_value(i, true)') }), [], 'a loop over something else may count from anywhere');
});

test('Y001 skips a Godot 3 project', () => {
  const godot3 = withProject({ 'project.godot': 'config_version=4\n\n[application]\n\nconfig/name="old"\n', 'a.gd': body('collision_layer = 3') }, (project) => scanProject(project, { only: ['Y001'] }).findings);
  assert.deepEqual(godot3, []);
});
