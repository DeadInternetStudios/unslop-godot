// K001 reads the scene files to learn whether the copies of a node share a resource. These cases are about
// what the scene files must say before it speaks and how it words what it found; the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');
const { propertyOf } = await lib('project/scene-tree.mjs');
const { resourceBehind } = await lib('project/resources.mjs');

const files = (extra) => ({ 'project.godot': projectGodot('4.3'), ...extra });
const scan = (extra) => withProject(files(extra), (project) => scanProject(project, { only: ['K001'] }).findings);

const ENEMY_GD = 'extends CharacterBody2D\n\n\nfunc hit() -> void:\n\t$Sprite2D.material.set_shader_parameter("flash", 1.0)\n';
const enemyScene = (material = '[sub_resource type="ShaderMaterial" id="M"]\n') => `[gd_scene load_steps=3 format=3]\n\n[ext_resource type="Script" path="res://enemy.gd" id="1_e"]\n\n${material}\n[node name="Enemy" type="CharacterBody2D"]\nscript = ExtResource("1_e")\n\n[node name="Sprite2D" type="Sprite2D" parent="."]\nmaterial = SubResource("M")\n`;
const copies = (...names) => `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="PackedScene" path="res://enemy.tscn" id="1_s"]\n\n[node name="Level" type="Node2D"]\n${names.map((n) => `\n[node name="${n}" parent="." instance=ExtResource("1_s")]\n`).join('')}`;

test('K001 counts the copies and names the scenes', () => {
  const two = scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': copies('A', 'B') });
  assert.equal(two.length, 1);
  assert.match(two[0].message, /one `ShaderMaterial` that both copies of `enemy.tscn` in `level.tscn` use/);
  const three = scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': copies('A', 'B', 'C') });
  assert.match(three[0].message, /that all 3 copies of `enemy.tscn` in `level.tscn` use/);
  assert.equal(three[0].confidence, 'high');
  assert.equal(three[0].facts.copies, 3);
});

test('K001 reports each resource once and lists the other places that change it', () => {
  const code = `${ENEMY_GD}\n\nfunc calm() -> void:\n\t$Sprite2D.material.set_shader_parameter("flash", 0.0)\n\n\nfunc glow() -> void:\n\t$Sprite2D.material.set_shader_parameter("flash", 0.5)\n`;
  const found = scan({ 'enemy.gd': code, 'enemy.tscn': enemyScene(), 'level.tscn': copies('A', 'B') });
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 5, 'the first change is where it points');
  assert.match(found[0].message, /The same resource is changed on lines 9 and 13\./);
});

test('K001 needs two copies in one scene before it is sure, and says what two scenes mean', () => {
  const two = (name) => `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="PackedScene" path="res://enemy.tscn" id="1_s"]\n\n[node name="${name}" type="Node2D"]\n\n[node name="E" parent="." instance=ExtResource("1_s")]\n`;
  const found = scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'one.tscn': two('One'), 'two.tscn': two('Two') });
  assert.equal(found.length, 1);
  assert.equal(found[0].confidence, 'medium');
  assert.match(found[0].message, /the object stays loaded/);
});

test('K001 stays quiet for one copy that nothing spawns, and speaks when a spawner loops', () => {
  const level = copies('Boss');
  assert.deepEqual(scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': level }), []);
  const spawner = (body) => `extends Node\n\nconst Enemy := preload("res://enemy.tscn")\n\n\n${body}\n`;
  const loop = scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': level, 'spawner.gd': spawner('func _ready() -> void:\n\tfor i in 4:\n\t\tadd_child(Enemy.instantiate())') });
  assert.equal(loop.length, 1);
  assert.match(loop[0].message, /`spawner.gd:8` copies that scene in a loop/);
  assert.equal(loop[0].confidence, 'medium');
  const timer = scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': level, 'spawner.gd': spawner('func _on_timer_timeout() -> void:\n\tadd_child(Enemy.instantiate())') });
  assert.match(timer[0].message, /copies that scene again and again/);
  const once = scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': level, 'spawner.gd': spawner('func start_level() -> void:\n\tadd_child(Enemy.instantiate())') });
  assert.deepEqual(once, [], 'a scene that is made once is not many copies');
});

test('K001 ignores a scene that a script only changes to', () => {
  const menu = 'extends Control\n\n\nfunc _on_start_pressed() -> void:\n\tget_tree().change_scene_to_file("res://enemy.tscn")\n';
  assert.deepEqual(scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': copies('Boss'), 'menu.gd': menu }), []);
});

test('K001 reads the resource flag from the scene, the file, and an override in the level', () => {
  const local = '[sub_resource type="ShaderMaterial" id="M"]\nresource_local_to_scene = true\n';
  assert.deepEqual(scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(local), 'level.tscn': copies('A', 'B') }), []);
  const override = `${copies('A', 'B')}\n[node name="Sprite2D" parent="A" index="0"]\nmaterial = SubResource("X")\n\n[node name="Sprite2D" parent="B" index="0"]\nmaterial = SubResource("Y")\n`
    .replace('[node name="Level"', '[sub_resource type="ShaderMaterial" id="X"]\n\n[sub_resource type="ShaderMaterial" id="Y"]\n\n[node name="Level"');
  assert.deepEqual(scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': override }), [], 'each copy has its own material');
  const same = override.replace('SubResource("Y")', 'SubResource("X")');
  assert.equal(scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': same }).length, 1, 'two copies given the same one share it');
});

test('K001 does not guess at a file it cannot read', () => {
  const scene = enemyScene('').replace('material = SubResource("M")', 'material = ExtResource("2_m")').replace('[ext_resource type="Script"', '[ext_resource type="Material" path="res://m.res" id="2_m"]\n[ext_resource type="Script"');
  assert.deepEqual(scan({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': scene, 'level.tscn': copies('A', 'B') }), [], 'a binary .res may be local to the scene');
});

test('K001 follows a shape through a variable and a wired node', () => {
  const scene = '[gd_scene load_steps=3 format=3]\n\n[ext_resource type="Script" path="res://a.gd" id="1_a"]\n\n[sub_resource type="CircleShape2D" id="S"]\n\n[node name="Root" type="Area2D"]\nscript = ExtResource("1_a")\nbody = NodePath("Body")\n\n[node name="Body" type="CollisionShape2D" parent="."]\nshape = SubResource("S")\n';
  const level = '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="PackedScene" path="res://a.tscn" id="1_s"]\n\n[node name="Level" type="Node2D"]\n\n[node name="A" parent="." instance=ExtResource("1_s")]\n\n[node name="B" parent="." instance=ExtResource("1_s")]\n';
  const viaVar = 'extends Area2D\n\n\nfunc grow(r: float) -> void:\n\tvar circle := $Body.shape as CircleShape2D\n\tcircle.radius = r\n';
  const found = scan({ 'a.gd': viaVar, 'a.tscn': scene, 'level.tscn': level });
  assert.equal(found.length, 1);
  assert.match(found[0].message, /`\$Body.shape` is one `CircleShape2D`/);
  const wired = 'extends Area2D\n\n@export var body: CollisionShape2D\n\n\nfunc grow(r: float) -> void:\n\tbody.shape.radius = r\n';
  assert.equal(scan({ 'a.gd': wired, 'a.tscn': scene, 'level.tscn': level }).length, 1);
  const reassigned = 'extends Area2D\n\n\nfunc grow(r: float) -> void:\n\tvar circle := $Body.shape as CircleShape2D\n\tcircle = CircleShape2D.new()\n\tcircle.radius = r\n';
  assert.deepEqual(scan({ 'a.gd': reassigned, 'a.tscn': scene, 'level.tscn': level }), [], 'the variable no longer holds the shared shape');
});

test('K001 leaves a field the resource does not have alone', () => {
  const scene = enemyScene().replace('ShaderMaterial', 'StandardMaterial3D');
  const code = 'extends CharacterBody2D\n\n\nfunc hit() -> void:\n\t$Sprite2D.material.not_a_property = 1\n\t$Sprite2D.material.set_shader_parameter("a", 1.0)\n';
  assert.deepEqual(scan({ 'enemy.gd': code, 'enemy.tscn': scene, 'level.tscn': copies('A', 'B') }), [], 'neither the field nor set_shader_parameter fits a StandardMaterial3D');
});

test('K001 is less sure about an exported resource, and names the file the copies share', () => {
  const stats = 'class_name Stats\nextends Resource\n\n@export var health := 10\n';
  const tres = '[gd_resource type="Resource" script_class="Stats" load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://stats.gd" id="1_s"]\n\n[resource]\nscript = ExtResource("1_s")\nhealth = 10\n';
  const code = 'extends Node2D\n\n@export var stats: Stats\n\n\nfunc hurt() -> void:\n\tstats.health -= 1\n';
  const scene = '[gd_scene load_steps=3 format=3]\n\n[ext_resource type="Script" path="res://goblin.gd" id="1_g"]\n[ext_resource type="Resource" path="res://goblin.tres" id="2_r"]\n\n[node name="Goblin" type="Node2D"]\nscript = ExtResource("1_g")\nstats = ExtResource("2_r")\n';
  const level = '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="PackedScene" path="res://goblin.tscn" id="1_s"]\n\n[node name="Level" type="Node2D"]\n\n[node name="A" parent="." instance=ExtResource("1_s")]\n\n[node name="B" parent="." instance=ExtResource("1_s")]\n';
  const found = scan({ 'stats.gd': stats, 'goblin.tres': tres, 'goblin.gd': code, 'goblin.tscn': scene, 'level.tscn': level });
  assert.equal(found.length, 1);
  assert.equal(found[0].confidence, 'medium');
  assert.equal(found[0].facts.shared, 'res://goblin.tres');
  assert.match(found[0].message, /`stats` is one `Stats` that both copies/);
  const hud = 'extends Control\n\n@export var stats: Stats\n';
  const hudScene = '[gd_scene load_steps=3 format=3]\n\n[ext_resource type="Script" path="res://hud.gd" id="1_h"]\n[ext_resource type="Resource" path="res://goblin.tres" id="2_r"]\n\n[node name="Hud" type="Control"]\nscript = ExtResource("1_h")\nstats = ExtResource("2_r")\n';
  assert.deepEqual(scan({ 'stats.gd': stats, 'goblin.tres': tres, 'goblin.gd': code, 'goblin.tscn': scene, 'level.tscn': level, 'hud.gd': hud, 'hud.tscn': hudScene }), [], 'a second script that is given the same resource reads it on purpose');
});

test('K001 skips a script the editor runs, a test, and a project made of loose files', () => {
  const base = { 'enemy.tscn': enemyScene(), 'level.tscn': copies('A', 'B') };
  assert.deepEqual(scan({ ...base, 'enemy.gd': `@tool\n${ENEMY_GD}` }), []);
  assert.equal(scan({ ...base, 'enemy.gd': ENEMY_GD }).length, 1);
  const loose = withProject({ 'enemy.gd': ENEMY_GD, 'enemy.tscn': enemyScene(), 'level.tscn': copies('A', 'B') }, (project) => scanProject(project, { only: ['K001'] }).findings, { loose: true });
  assert.deepEqual(loose, []);
});

test('K001 does not count a value every copy writes the same way when it starts', () => {
  const setup = (value, fn = '_ready') => `extends CharacterBody2D\n\n@export var tint := Color.WHITE\n\n\nfunc ${fn}() -> void:\n\t$Sprite2D.material.set_shader_parameter("tint", ${value})\n`;
  const base = { 'enemy.tscn': enemyScene(), 'level.tscn': copies('A', 'B') };
  assert.deepEqual(scan({ ...base, 'enemy.gd': setup('Color.RED') }), []);
  assert.deepEqual(scan({ ...base, 'enemy.gd': setup('Color(1, 0, 0)') }), []);
  assert.equal(scan({ ...base, 'enemy.gd': setup('tint') }).length, 1, 'each copy has its own tint');
  assert.equal(scan({ ...base, 'enemy.gd': setup('Color.RED', 'hit') }).length, 1, 'a change made later is the one that hurts');
});

test('propertyOf gives the last scene that writes the property, and resourceBehind says if it is local', () => {
  withProject(files({
    'enemy.gd': ENEMY_GD,
    'enemy.tscn': enemyScene('[sub_resource type="ShaderMaterial" id="M"]\nresource_local_to_scene = true\n'),
    'level.tscn': `${copies('A')}\n[sub_resource type="ShaderMaterial" id="X"]\n\n[node name="Sprite2D" parent="A" index="0"]\nmaterial = SubResource("X")\n`,
    'plain.tres': '[gd_resource type="ShaderMaterial" format=3]\n\n[resource]\n',
  }), (project) => {
    const tree = project.trees.tree('res://level.tscn');
    const sprite = tree.root.children.get('A').children.get('Sprite2D');
    const given = propertyOf(sprite, 'material');
    assert.equal(given.scene, 'res://level.tscn');
    assert.equal(given.raw, 'SubResource("X")');
    assert.equal(resourceBehind(project, given.scene, given.raw).local, false);
    const own = propertyOf(project.trees.tree('res://enemy.tscn').root.children.get('Sprite2D'), 'material');
    assert.equal(own.scene, 'res://enemy.tscn');
    const behind = resourceBehind(project, own.scene, own.raw);
    assert.equal(behind.local, true);
    assert.equal(behind.builtIn, true);
    assert.equal(propertyOf(sprite, 'no_such_property'), null);
  });
});

test('K001 tells the fix for a variable filled in before _ready() to set it again', () => {
  const code = 'extends CharacterBody2D\n\n@onready var mat: ShaderMaterial = $Sprite2D.material\n\n\nfunc hit() -> void:\n\tmat.set_shader_parameter("flash", 1.0)\n';
  const found = scan({ 'enemy.gd': code, 'enemy.tscn': enemyScene(), 'level.tscn': copies('A', 'B') });
  assert.equal(found.length, 1);
  assert.match(found[0].fix.note, /`mat` is filled in before `_ready\(\)` runs, so set it again after the copy is made: `mat = \$Sprite2D.material`/);
  const local = 'extends CharacterBody2D\n\n\nfunc hit() -> void:\n\tvar mat: ShaderMaterial = $Sprite2D.material\n\tmat.set_shader_parameter("flash", 1.0)\n';
  assert.doesNotMatch(scan({ 'enemy.gd': local, 'enemy.tscn': enemyScene(), 'level.tscn': copies('A', 'B') })[0].fix.note, /set it again/);
});
