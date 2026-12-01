// K009 reads what goes into a JSON.stringify call and names the values that come out as text.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const scan = (text, version = '4.3') => withProject({ 'project.godot': projectGodot(version), 'a.gd': `extends Node2D\n\nvar tint := Color.RED\n\n\nfunc save(delta: float, v: Vector2) -> void:\n${text.split('\n').map((l) => `\t${l}`).join('\n')}\n` }, (project) => scanProject(project, { only: ['K009'] }).findings);

test('K009 names every value that comes out as text, and counts the rest', () => {
  const [f] = scan('print(JSON.stringify({"a": position, "b": tint, "c": scale, "d": global_position, "e": 1}))');
  assert.match(f.message, /`a` \(Vector2\), `b` \(Color\), `c` \(Vector2\) and 1 more are written/);
  assert.deepEqual(f.facts.values.map((x) => x.name), ['a', 'b', 'c', 'd']);
});

test('K009 reads entries put into a variable after it was made', () => {
  assert.equal(scan('var d := {}\nd["p"] = position\nprint(JSON.stringify(d))').length, 1);
  assert.equal(scan('var d := {"x": 1}\nd.erase("x")\nprint(JSON.stringify(d))').length, 0);
  assert.equal(scan('var d := {}\nif delta > 0.0:\n\td["t"] = tint\nprint(JSON.stringify(d))').length, 1);
});

test('K009 sees a parameter that holds a vector, and leaves values it cannot type', () => {
  assert.equal(scan('print(JSON.stringify(v))').length, 1);
  assert.equal(scan('print(JSON.stringify({"v": get_node("x").position}))').length, 0, 'an untyped path says nothing about the type');
  assert.equal(scan('print(JSON.stringify({"v": v.x, "y": v.y}))').length, 0);
});

test('K009 says what to do for this version', () => {
  assert.match(scan('print(JSON.stringify(position))', '4.3')[0].fix.note, /var_to_str/);
  assert.match(scan('print(JSON.stringify(position))', '4.3')[0].fix.note, /needs Godot 4\.4/);
  assert.match(scan('print(JSON.stringify(position))', '4.5')[0].fix.note, /JSON\.from_native/);
  assert.doesNotMatch(scan('print(JSON.stringify(position))', '4.5')[0].fix.note, /needs Godot 4\.4/);
});

test('K009 stays quiet in a script that converts the values back itself', () => {
  assert.equal(scan('print(JSON.stringify(position))\nvar back = str_to_var("Vector2(1, 2)")').length, 0);
  assert.equal(scan('var back = JSON.to_native(JSON.parse_string("{}"))\nprint(JSON.stringify(position))', '4.5').length, 0);
});

test('K009 skips a Godot 3 project', () => {
  const godot3 = withProject({ 'project.godot': 'config_version=4\n\n[application]\n\nconfig/name="old"\n', 'a.gd': 'extends Node2D\n\nfunc save() -> void:\n\tprint(JSON.stringify(position))\n' }, (project) => scanProject(project, { only: ['K009'] }).findings);
  assert.deepEqual(godot3, []);
});
