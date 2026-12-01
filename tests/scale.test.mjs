// Y002 speaks about a scale on a body that is certainly a RigidBody and is not frozen. These cases are about
// what counts as a scale, which scene is blamed, and how the finding is worded; the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const run = (extra, version = '4.3') => withProject({ 'project.godot': projectGodot(version), ...extra }, (project) => scanProject(project, { only: ['Y002'] }).findings);
const body = (type, props = '', children = '') => `[gd_scene format=3]\n\n[node name="Body" type="${type}"]\n${props}${children}`;
const shape = '\n[node name="CollisionShape2D" type="CollisionShape2D" parent="."]\n';

test('Y002 reads a scale from a vector and from a transform, with the 0.05 the editor allows', () => {
  const at = (props, type = 'RigidBody2D') => run({ 'b.tscn': body(type, props) });
  assert.equal(at('scale = Vector2(1.04, 0.97)\n').length, 0, 'inside what the editor allows');
  assert.equal(at('scale = Vector2(1.06, 1)\n').length, 1);
  assert.equal(at('scale = Vector2(0.5, 0.5)\n').length, 1);
  assert.equal(at('transform = Transform2D(0, 1, -1, 0, 5, 5)\n').length, 0, 'turned a quarter, same size');
  assert.equal(at('transform = Transform2D(2, 0, 0, 2, 5, 5)\n').length, 1);
  assert.equal(at('transform = Transform3D(0.8, 0.6, 0, -0.6, 0.8, 0, 0, 0, 1, 0, 0, 0)\n', 'RigidBody3D').length, 0, 'turned about z, same size');
  assert.equal(at('transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0)\n', 'RigidBody3D').length, 1);
  assert.equal(at('scale = Vector2(size, 1)\n').length, 0, 'a value it cannot read is left alone');
});

test('Y002 calls a sign flip a mirror, and a resize a scale', () => {
  const flip = run({ 'b.tscn': body('RigidBody2D', 'scale = Vector2(-1, 1)\n') });
  assert.equal(flip.length, 1);
  assert.match(flip[0].message, /with a mirrored scale \(-1, 1\), and Godot throws away the scale of a RigidBody2D/);
  const big = run({ 'b.tscn': body('RigidBody3D', 'transform = Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0)\n') });
  assert.match(big[0].message, /with a scale of \(2, 2, 2\)/);
  const mirror3 = run({ 'b.tscn': body('RigidBody3D', 'transform = Transform3D(-1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)\n') });
  assert.deepEqual(mirror3, [], 'the engine keeps a mirror of a RigidBody3D, so a mirror alone is not a bug in 3D');
  const both = run({ 'b.tscn': body('RigidBody3D', 'transform = Transform3D(-2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0)\n') });
  assert.match(both[0].message, /with a scale of \(-2, -2, -2\)/, 'the engine reads a mirrored 3D transform as all three negative');
});

test('Y002 names the collision shapes of the body in its advice', () => {
  const found = run({ 'b.tscn': body('RigidBody2D', 'scale = Vector2(2, 2)\n', shape) });
  assert.equal(found.length, 1);
  assert.match(found[0].fix.note, /scale what it is made of: `CollisionShape2D`/);
  assert.match(found[0].fix.note, /size of the shape itself: a RectangleShape2D has `size`, a CircleShape2D has `radius`/);
  assert.equal(found[0].fix.tier, 'manual');
  assert.equal(found[0].confidence, 'high');
  assert.deepEqual(found[0].facts, { body: 'RigidBody2D', node: 'Body', scale: [2, 2] });
});

test('Y002 blames the scene that writes the scale, once', () => {
  const ball = body('RigidBody2D', 'scale = Vector2(2, 2)\n');
  const level = '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="PackedScene" path="res://ball.tscn" id="1_b"]\n\n[node name="Level" type="Node2D"]\n\n[node name="A" parent="." instance=ExtResource("1_b")]\n\n[node name="B" parent="." instance=ExtResource("1_b")]\nscale = Vector2(3, 3)\n';
  const found = run({ 'ball.tscn': ball, 'level.tscn': level });
  assert.deepEqual(found.map((f) => `${f.file}:${f.line}`).sort(), ['ball.tscn:4', 'level.tscn:10']);
});

test('Y002 lets a scene put the body back to 1 or freeze it', () => {
  const base = body('RigidBody2D', 'scale = Vector2(2, 2)\n');
  const level = (props) => `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="PackedScene" path="res://ball.tscn" id="1_b"]\n\n[node name="Level" type="Node2D"]\n\n[node name="A" parent="." instance=ExtResource("1_b")]\n${props}`;
  assert.deepEqual(run({ 'ball.tscn': base, 'level.tscn': level('scale = Vector2(1, 1)\n') }).map((f) => f.file), ['ball.tscn'], 'the copy is back at 1, the scene on its own is not');
  assert.deepEqual(run({ 'ball.tscn': base, 'level.tscn': level('scale = Vector2(3, 3)\nfreeze = true\n') }).map((f) => f.file), ['ball.tscn'], 'a frozen copy keeps the scale');
});

test('Y002 judges a body that comes from an inherited scene by its real type', () => {
  const crate = body('RigidBody3D', 'transform = Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0)\n');
  const heavy = '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="PackedScene" path="res://crate.tscn" id="1_c"]\n\n[node name="Heavy" instance=ExtResource("1_c")]\nmass = 50.0\n';
  const found = run({ 'crate.tscn': crate, 'heavy.tscn': heavy });
  assert.deepEqual(found.map((f) => f.file), ['crate.tscn'], 'the scale is the base scene\'s, and it is reported there');
});

test('Y002 finds the spawned scene through a variable and a constant', () => {
  const ball = body('RigidBody2D', '', shape);
  const spawn = (decl) => `extends Node2D\n\n${decl}\n\n\nfunc spawn() -> void:\n\tvar b = Ball.instantiate()\n\tb.scale = Vector2(2, 2)\n`;
  assert.equal(run({ 'ball.tscn': ball, 's.gd': spawn('const Ball = preload("res://ball.tscn")') }).length, 1);
  assert.equal(run({ 'ball.tscn': ball, 's.gd': spawn('var Ball = load("res://ball.tscn")') }).length, 1);
  assert.equal(run({ 'ball.tscn': ball, 's.gd': spawn('@export var Ball: PackedScene') }).length, 0, 'which scene it is cannot be told');
  assert.equal(run({ 'ball.tscn': body('CharacterBody2D', '', shape), 's.gd': spawn('const Ball = preload("res://ball.tscn")') }).length, 0);
  assert.equal(run({ 'ball.tscn': body('RigidBody2D', 'freeze = true\n', shape), 's.gd': spawn('const Ball = preload("res://ball.tscn")') }).length, 0, 'a body that is frozen in its scene');
});

test('Y002 leaves a RigidBody3D alone in a project that uses Jolt, and a RigidBody2D never', () => {
  const jolt = (extra) => ({ 'project.godot': 'config_version=5\n\n[application]\n\nconfig/name="x"\nconfig/features=PackedStringArray("4.4")\n\n[physics]\n\n3d/physics_engine="Jolt Physics"\n', ...extra });
  const scan = (files) => withProject(files, (project) => scanProject(project, { only: ['Y002'] }).findings);
  const crate = body('RigidBody3D', 'transform = Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0)\n');
  const code = 'extends RigidBody3D\n\n\nfunc grow() -> void:\n\tscale = Vector3(2, 2, 2)\n';
  assert.equal(scan(jolt({ 'c.tscn': crate, 'c.gd': code })).length, 0);
  assert.equal(scan({ 'project.godot': projectGodot('4.4'), 'c.tscn': crate, 'c.gd': code }).length, 2, 'without the setting it is GodotPhysics3D');
  assert.equal(scan({ 'project.godot': 'config_version=5\n\n[physics]\n\n3d/physics_engine="DEFAULT"\n', 'c.tscn': crate }).length, 1, 'DEFAULT is GodotPhysics3D on every version measured');
  assert.equal(scan({ 'project.godot': 'config_version=5\n\n[physics]\n\n3d/physics_engine="GodotPhysics3D"\n', 'c.tscn': crate }).length, 1);
  assert.equal(scan(jolt({ 'b.tscn': body('RigidBody2D', 'scale = Vector2(2, 2)\n') })).length, 1, 'the 3D engine does not matter to 2D');
});

test('Y002 follows a node path only when every scene the script is in agrees', () => {
  const script = 'extends Node2D\n\n\nfunc grow() -> void:\n\t$Body.scale = Vector2(2, 2)\n';
  const scene = (type) => `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://m.gd" id="1_m"]\n\n[node name="Main" type="Node2D"]\nscript = ExtResource("1_m")\n\n[node name="Body" type="${type}" parent="."]\n`;
  assert.equal(run({ 'm.gd': script, 'a.tscn': scene('RigidBody2D') }).length, 1);
  assert.equal(run({ 'm.gd': script, 'a.tscn': scene('RigidBody2D'), 'b.tscn': scene('Area2D') }).length, 0, 'one of the scenes has an Area2D there');
  assert.equal(run({ 'm.gd': script }).length, 0, 'no scene says what $Body is');
});

test('Y002 says every line of a body that is scaled more than once, and stays on the first', () => {
  const found = run({ 'b.gd': 'extends RigidBody2D\n\n\nfunc grow() -> void:\n\tscale = Vector2(2, 2)\n\tscale.y = 3.0\n\tself.scale *= 2.0\n' });
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 5);
  assert.match(found[0].message, /The same body is scaled on lines 6, 7 too\./);
  assert.match(found[0].message, /this script extends a RigidBody2D/);
  assert.deepEqual(found[0].facts.lines, [5, 6, 7]);
});

test('Y002 does not count a scale of 1, a variable of the script, or a body that is made to move by hand', () => {
  assert.equal(run({ 'b.gd': 'extends RigidBody2D\n\n\nfunc reset() -> void:\n\tscale = Vector2(1.0, 1.0)\n\tscale.x = 1\n\tset_scale(Vector2.ONE)\n' }).length, 0);
  assert.equal(run({ 'b.gd': 'extends RigidBody2D\n\n\nfunc _ready() -> void:\n\tvar scale := 2.0\n\tscale = 3.0\n' }).length, 0, 'a local variable that happens to be called scale');
  assert.equal(run({ 'b.gd': 'extends RigidBody2D\n\nvar spin := 1.0\n\n\nfunc _ready() -> void:\n\tspin = 2.0\n' }).length, 0);
  assert.equal(run({ 'b.gd': 'extends RigidBody2D\n\n\nfunc _ready() -> void:\n\tfreeze_mode = RigidBody2D.FREEZE_MODE_KINEMATIC\n\tfreeze = true\n\tscale = Vector2(2, 2)\n' }).length, 0, 'freeze is turned on in the script');
});

test('Y002 leaves test scripts, tool scripts and old projects alone', () => {
  const code = 'extends RigidBody2D\n\n\nfunc grow() -> void:\n\tscale = Vector2(2, 2)\n';
  assert.equal(run({ 'tests/test_b.gd': code }).length, 0);
  assert.equal(run({ 'b.gd': `@tool\n${code}` }).length, 0);
  assert.equal(run({ 'b.gd': code }).length, 1);
  assert.equal(run({ 'b.tscn': body('RigidBody2D', 'scale = Vector2(2, 2)\n') }).length, 1);
  withProject({ 'project.godot': 'config_version=4\n\n[application]\n\nconfig/name="old"\n', 'b.gd': code, 'b.tscn': body('RigidBody2D', 'scale = Vector2(2, 2)\n') }, (project) => {
    assert.equal(scanProject(project, { only: ['Y002'] }).findings.length, 0, 'a Godot 3 project');
  });
});

test('Y002 also speaks for a script pasted on its own, when the script extends the body', () => {
  const found = withProject({ 'b.gd': 'extends RigidBody3D\n\n\nfunc grow() -> void:\n\tscale = Vector3(2, 2, 2)\n' }, (project) => {
    assert.equal(project.loose, true);
    return scanProject(project, { only: ['Y002'] }).findings;
  }, { loose: true });
  assert.equal(found.length, 1);
  assert.match(found[0].message, /this script extends a RigidBody3D/);
  assert.match(found[0].fix.note, /its CollisionShape3D \(its Scale.*\) and the mesh/);
});
