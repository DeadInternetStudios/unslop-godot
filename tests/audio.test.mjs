// G021 follows a sound from `play()` to the free that cuts it off. These cases are about how far it
// follows and what it will not guess; the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const scan = (files, version = '4.3') => withProject({ 'project.godot': projectGodot(version), ...files }, (project) => scanProject(project, { only: ['G021'] }).findings);

/** A script with a typed player and the given function bodies. */
const script = (...bodies) => `extends Node2D\n\n@onready var sfx: AudioStreamPlayer2D = $Sfx\n\n\n${bodies.join('\n\n\n')}\n`;
const fn = (name, text) => `func ${name}() -> void:\n${text.split('\n').map((l) => `\t${l}`).join('\n')}`;

test('G021 follows a free through two calls of the script and no further', () => {
  const chain = (depth) => {
    const funcs = [fn('start', 'sfx.play()\n_a()')];
    const names = ['_a', '_b', '_c'];
    for (let i = 0; i < depth; i++) funcs.push(fn(names[i], i === depth - 1 ? 'queue_free()' : `${names[i + 1]}()`));
    return script(...funcs);
  };
  assert.equal(scan({ 'a.gd': chain(1) }).length, 1);
  assert.equal(scan({ 'a.gd': chain(2) }).length, 1);
  assert.deepEqual(scan({ 'a.gd': chain(3) }), [], 'three calls deep is out of reach');
});

test('G021 does not count a free that comes after the function it calls waits', () => {
  const found = scan({ 'a.gd': script(fn('start', 'sfx.play()\n_remove()'), fn('_remove', 'await get_tree().create_timer(1.0).timeout\nqueue_free()')) });
  assert.deepEqual(found, []);
});

test('G021 is sure when the free always follows, and says "likely" when a condition decides it', () => {
  const sure = scan({ 'a.gd': script(fn('start', 'sfx.play()\nqueue_free()')) });
  assert.equal(sure[0].confidence, 'high');
  const inBranch = scan({ 'a.gd': script(fn('start', 'if true:\n\tsfx.play()\n\tqueue_free()')) });
  assert.equal(inBranch[0].confidence, 'high', 'the free is in the branch that plays, so it follows the play');
  const conditional = scan({ 'a.gd': script(fn('start', 'sfx.play()\nif randf() > 0.5:\n\tqueue_free()')) });
  assert.equal(conditional[0].confidence, 'medium');
  const through = scan({ 'a.gd': script(fn('start', 'sfx.play()\n_remove()'), fn('_remove', 'if randf() > 0.5:\n\tqueue_free()')) });
  assert.equal(through[0].confidence, 'medium');
});

test('G021 does not mix up the branches of an if or a match', () => {
  assert.deepEqual(scan({ 'a.gd': script(fn('start', 'if randf() > 0.5:\n\tsfx.play()\nelif randf() > 0.2:\n\tqueue_free()')) }), []);
  assert.deepEqual(scan({ 'a.gd': script(fn('start', 'match randi():\n\t0:\n\t\tsfx.play()\n\t1:\n\t\tqueue_free()')) }), []);
  assert.equal(scan({ 'a.gd': script(fn('start', 'match randi():\n\t0:\n\t\tsfx.play()\n\t\tqueue_free()')) }).length, 1);
});

test('G021 asks the scene what the node is, and is less sure about a 3D player', () => {
  const scene = (type) => `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://a.gd" id="1_a"]\n\n[node name="Root" type="Node2D"]\nscript = ExtResource("1_a")\n\n[node name="Sfx" type="${type}" parent="."]\n`;
  const code = 'extends Node2D\n\n\nfunc start() -> void:\n\t$Sfx.play()\n\tqueue_free()\n';
  assert.deepEqual(scan({ 'a.gd': code }), [], 'without a scene or a type the node could be anything');
  assert.equal(scan({ 'a.gd': code, 'a.tscn': scene('AudioStreamPlayer') })[0].confidence, 'high');
  assert.equal(scan({ 'a.gd': code, 'a.tscn': scene('AudioStreamPlayer3D') })[0].confidence, 'medium');
  assert.deepEqual(scan({ 'a.gd': code, 'a.tscn': scene('AnimationPlayer') }), []);
  assert.deepEqual(scan({ 'a.gd': code, 'a.tscn': scene('Node') }), []);
});

test('G021 wants every scene that attaches the script to agree', () => {
  const scene = (type) => `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://a.gd" id="1_a"]\n\n[node name="Root" type="Node2D"]\nscript = ExtResource("1_a")\n\n[node name="Sfx" type="${type}" parent="."]\n`;
  const code = 'extends Node2D\n\n\nfunc start() -> void:\n\t$Sfx.play()\n\tqueue_free()\n';
  assert.equal(scan({ 'a.gd': code, 'one.tscn': scene('AudioStreamPlayer'), 'two.tscn': scene('AudioStreamPlayer2D') }).length, 1);
  assert.deepEqual(scan({ 'a.gd': code, 'one.tscn': scene('AudioStreamPlayer'), 'two.tscn': scene('AnimationPlayer') }), []);
});

test('G021 reads a scene that builds on the script, and a player that is a node of the scene it instances', () => {
  const base = 'extends Node2D\n\n\nfunc start() -> void:\n\t$Sfx.play()\n\tqueue_free()\n';
  const child = 'extends "res://a.gd"\n';
  const scene = '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://b.gd" id="1_b"]\n\n[node name="Root" type="Node2D"]\nscript = ExtResource("1_b")\n\n[node name="Sfx" type="AudioStreamPlayer2D" parent="."]\n';
  assert.equal(scan({ 'a.gd': base, 'b.gd': child, 'b.tscn': scene }).length, 1);
});

test('G021 only counts a player that is made and added below this node', () => {
  const make = (extra) => script(fn('start', `var p := AudioStreamPlayer.new()\n${extra}\np.play()\nqueue_free()`));
  assert.equal(scan({ 'a.gd': make('add_child(p)') }).length, 1);
  assert.deepEqual(scan({ 'a.gd': make('') }), [], 'never added');
  assert.deepEqual(scan({ 'a.gd': make('get_tree().root.add_child(p)') }), [], 'added to the root, so it stays');
  assert.deepEqual(scan({ 'a.gd': make('add_child(p)\nadd_child(p)') }), [], 'added twice: not a shape the rule reads');
  assert.deepEqual(scan({ 'a.gd': make('add_child(p)\np.reparent(get_tree().root)') }), []);
});

test('G021 leaves alone lambdas, tests, inner classes, a Godot 3 project and a free the script defines itself', () => {
  assert.deepEqual(scan({ 'a.gd': script(fn('start', 'var f := func() -> void:\n\tsfx.play()\n\tqueue_free()\nf.call()')) }), []);
  assert.deepEqual(scan({ 'tests/test_a.gd': script(fn('start', 'sfx.play()\nqueue_free()')) }), []);
  assert.deepEqual(scan({ 'a.gd': 'extends Node\n\nclass Inner extends Node2D:\n\t@onready var sfx: AudioStreamPlayer2D = $Sfx\n\n\tfunc start() -> void:\n\t\tsfx.play()\n\t\tqueue_free()\n' }), []);
  const godot3 = withProject({ 'project.godot': 'config_version=4\n\n[application]\n\nconfig/name="old"\n', 'a.gd': script(fn('start', 'sfx.play()\nqueue_free()')) }, (project) => scanProject(project, { only: ['G021'] }).findings);
  assert.deepEqual(godot3, []);
  assert.deepEqual(scan({ 'a.gd': script(fn('start', 'sfx.play()\nqueue_free()'), 'func queue_free() -> void:\n\thide()') }), []);
});

test('G021 does not read a play() that waits for the end of the sound some other way', () => {
  assert.deepEqual(scan({ 'a.gd': script(fn('start', 'sfx.play()\nawait sfx.finished\nqueue_free()')) }), []);
  assert.deepEqual(scan({ 'a.gd': script(fn('start', 'sfx.play()\nawait get_tree().process_frame\nqueue_free()')) }), []);
  assert.deepEqual(scan({ 'a.gd': script(fn('start', 'sfx.play()\nif not sfx.playing:\n\tqueue_free()')) }), []);
});
