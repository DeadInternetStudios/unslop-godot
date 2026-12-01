// I004 needs three things before it speaks: a camera, a 2D script that is not interface, and a point used as a position.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const CAMERA = 'extends Node\n\nfunc _ready() -> void:\n\tadd_child(Camera2D.new())\n';
const scan = (files) => withProject({ 'project.godot': projectGodot('4.3'), ...files }, (project) => scanProject(project, { only: ['I004'] }).findings);
const body = (base, text) => `extends ${base}\n\n\nfunc aim() -> void:\n${text.split('\n').map((l) => `\t${l}`).join('\n')}\n`;

test('I004 counts a camera that the code makes as well as one in a scene', () => {
  const code = body('Node2D', 'look_at(get_viewport().get_mouse_position())');
  assert.deepEqual(scan({ 'a.gd': code }), [], 'no camera in the project');
  assert.equal(scan({ 'a.gd': code, 'cam.gd': CAMERA }).length, 1);
});

test('I004 follows the point through one local, and reads only the line that uses it', () => {
  const files = (text) => ({ 'a.gd': body('Node2D', text), 'cam.gd': CAMERA });
  assert.equal(scan(files('var m := get_viewport().get_mouse_position()\nlook_at(m)')).length, 1);
  assert.equal(scan(files('var m := get_viewport().get_mouse_position()\nglobal_position = m')).length, 1);
  assert.deepEqual(scan(files('var m := get_viewport().get_mouse_position()\nif m.x < 10.0:\n\tglobal_position.x += 1.0')), [], 'the block under the condition is not about the mouse');
  assert.deepEqual(scan(files('var m := get_viewport().get_mouse_position()\nprint(m)')), []);
  assert.deepEqual(scan(files('var m := get_viewport().get_mouse_position()\nvar other := m\nlook_at(other)')), [], 'two locals deep is out of reach');
});

test('I004 leaves interface scripts, 3D scripts and scripts that only say position in a name', () => {
  const same = 'look_at(get_viewport().get_mouse_position())';
  assert.deepEqual(scan({ 'a.gd': body('Control', same), 'cam.gd': CAMERA }), []);
  assert.deepEqual(scan({ 'a.gd': body('Node3D', 'var camera: Camera3D = null\nvar from := camera.project_ray_origin(get_viewport().get_mouse_position())\nprint(from)'), 'cam.gd': CAMERA }), []);
  assert.deepEqual(scan({ 'a.gd': body('Node2D', 'var hover_positions := get_viewport().get_mouse_position()\nprint(hover_positions)'), 'cam.gd': CAMERA }), []);
});

test('I004 replaces the call with the world point and nothing else', () => {
  const [found] = scan({ 'a.gd': body('Node2D', 'global_position = get_viewport().get_mouse_position()'), 'cam.gd': CAMERA });
  assert.equal(found.fix.tier, 'review');
  assert.equal(found.fix.edits[0].text, 'get_global_mouse_position()');
  assert.equal(found.fix.edits.length, 1);
});

test('I004 leaves a script that has its own get_global_mouse_position', () => {
  const own = 'extends Node2D\n\n\nfunc get_global_mouse_position() -> Vector2:\n\treturn Vector2.ZERO\n\n\nfunc aim() -> void:\n\tlook_at(get_viewport().get_mouse_position())\n';
  assert.deepEqual(scan({ 'a.gd': own, 'cam.gd': CAMERA }), []);
});
