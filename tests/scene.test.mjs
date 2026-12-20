// The scene reader: what it takes from .tscn and .tres text, and what it keeps for rules to point at.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, scanFiles } from './harness.mjs';
import { lib } from './helpers.mjs';

const { parseScene, nodePathOf, decodeValue } = await lib('project/scene.mjs');

const PLAYER = `[gd_scene load_steps=4 format=3 uid="uid://b1abc"]

[ext_resource type="Script" path="res://player.gd" id="1_abc"]
[ext_resource type="PackedScene" uid="uid://c2def" path="res://bullet.tscn" id="2_def"]

[sub_resource type="RectangleShape2D" id="RectangleShape2D_x1"]
size = Vector2(16, 32)

[node name="Player" type="CharacterBody2D" groups=["players", "alive"]]
script = ExtResource("1_abc")
metadata/_edit_group_ = true

[node name="Sprite" type="Sprite2D" parent="."]
position = Vector2(0, -8)

[node name="Muzzle" type="Marker2D" parent="Sprite"]
unique_name_in_owner = true

[node name="Gun" parent="." instance=ExtResource("2_def")]

[connection signal="body_entered" from="Sprite" to="." method="_on_body_entered" flags=3]
`;

test('header, resources, nodes and connections are read with their lines', () => {
  const s = parseScene(PLAYER);
  assert.equal(s.kind, 'scene');
  assert.equal(s.format, 3);
  assert.deepEqual([...s.extResources.keys()], ['1_abc', '2_def']);
  assert.equal(s.extResources.get('1_abc').path, 'res://player.gd');
  assert.equal(s.extResources.get('2_def').uid, 'uid://c2def');
  assert.equal(s.subResources.get('RectangleShape2D_x1').type, 'RectangleShape2D');
  assert.deepEqual(s.nodes.map((n) => [n.name, n.type, n.parent, n.line]), [
    ['Player', 'CharacterBody2D', null, 9],
    ['Sprite', 'Sprite2D', '.', 13],
    ['Muzzle', 'Marker2D', 'Sprite', 16],
    ['Gun', null, '.', 19],
  ]);
  assert.deepEqual(s.nodes[0].groups, ['players', 'alive']);
  assert.deepEqual(s.nodes[0].scriptRef, { ref: 'ExtResource', id: '1_abc', legacyId: false });
  assert.equal(s.nodes[2].unique, true);
  assert.deepEqual(s.nodes[3].instance, { ref: 'ExtResource', id: '2_def', legacyId: false });
  assert.deepEqual(s.connections.map((c) => [c.signal, c.from, c.to, c.method, c.flags, c.line]), [['body_entered', 'Sprite', '.', '_on_body_entered', 3, 21]]);
  assert.deepEqual(s.errors, []);
});

test('node paths run from the root: the root is ".", children are joined with slashes', () => {
  const s = parseScene(PLAYER);
  assert.deepEqual(s.nodes.map(nodePathOf), ['.', 'Sprite', 'Sprite/Muzzle', 'Gun']);
});

test('offsets of an attribute point at its text, so a rule can patch it', () => {
  const s = parseScene(PLAYER);
  const method = s.connections[0].attrs.get('method');
  assert.equal(PLAYER.slice(method.s, method.e), '"_on_body_entered"');
  const prop = s.nodes[0].props.get('script');
  assert.equal(PLAYER.slice(prop.s, prop.e), 'ExtResource("1_abc")');
  assert.equal(prop.line, 10);
});

test('values that run over several lines stay whole, and the next block still starts where it should', () => {
  const text = `[gd_scene format=3]

[node name="Root" type="Node"]
data = {
"a": [1, 2],
"b": "line one
line two"
}
other = 5

[node name="Child" type="Node" parent="."]
`;
  const s = parseScene(text);
  assert.equal(s.nodes.length, 2);
  assert.match(s.nodes[0].props.get('data').raw, /^\{[\s\S]*line two"\n\}$/);
  assert.equal(s.nodes[0].props.get('other').raw, '5');
  assert.equal(s.nodes[1].line, 11);
  assert.deepEqual(s.errors, []);
});

test('multiline scene headers and properties retain edit offsets with CRLF and LF', () => {
  for (const eol of ['\n', '\r\n']) {
    const text = ['[gd_scene format=3]', '[node name="Root"', 'type="Sprite"]',
      'metadata/ids = [1,', '2,', '3]', ''].join(eol);
    const { nodes: [node] } = parseScene(text);
    const type = node.attrs.get('type');
    const ids = node.props.get('metadata/ids');
    assert.equal(text.slice(type.s, type.e), '"Sprite"');
    assert.equal(text.slice(ids.s, ids.e), ['[1,', '2,', '3]'].join(eol));
    assert.equal(text.slice(ids.s, ids.e), ids.raw);
    assert.equal(node.block.lastLine, 6);
    assert.equal(text.slice(0, type.s) + '"Sprite2D"' + text.slice(type.e), text.replace('"Sprite"', '"Sprite2D"'));
  }
});

test('a Godot 3 scene reads too: format 2 and integer resource ids', () => {
  const text = `[gd_scene load_steps=2 format=2]

[ext_resource path="res://Player.gd" type="Script" id=1]

[node name="Player" type="KinematicBody2D"]
script = ExtResource( 1 )
`;
  const s = parseScene(text);
  assert.equal(s.format, 2);
  assert.equal(s.extResources.get('1').path, 'res://Player.gd');
  assert.deepEqual(s.nodes[0].scriptRef, { ref: 'ExtResource', id: '1', legacyId: true });
});

test('a resource file has its [resource] block and embedded script source', () => {
  const text = `[gd_resource type="Resource" script_class="Item" load_steps=2 format=3]

[sub_resource type="GDScript" id="GDScript_1"]
script/source = "extends Node
func f():
\\tpass
"

[resource]
name = "Sword"
`;
  const s = parseScene(text);
  assert.equal(s.kind, 'resource');
  assert.equal(s.subResources.get('GDScript_1').block.props.get('script/source').raw.startsWith('"extends Node'), true);
  assert.equal(s.resource.props.get('name').raw, '"Sword"');
});

test('Windows line endings do not leak into values or shift lines', () => {
  const text = PLAYER.replace(/\n/g, '\r\n');
  const s = parseScene(text);
  assert.equal(s.nodes[1].line, 13);
  assert.equal(s.nodes[1].props.get('position').raw, 'Vector2(0, -8)');
  assert.equal(s.connections[0].method, '_on_body_entered');
});

test('text that is not a scene never throws and says what it could not read', () => {
  for (const junk of ['', 'hello world', '[node', '[node name="x"', 'a = b\n[gd_scene format=3]\nzzz', '\u0000\u0001', '[gd_scene format=3]\n[node name="a" type="Node" parent="\n']) {
    const s = parseScene(junk);
    assert.ok(Array.isArray(s.errors));
  }
  const s = parseScene('[gd_scene format=3]\n\nnot a property line\n[node name="a" type="Node"]\n');
  assert.equal(s.nodes.length, 1);
  assert.equal(s.errors.length, 1);
  assert.equal(s.errors[0].line, 3);
});

const BODY = '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n[node name="Player" type="Node2D" parent="."]\n';

test('a node line that cannot be placed is set apart, and no list holds a half-read value', () => {
  const cases = [
    ['a parent that is cut off', `${BODY}[node name="Sprite" type="Sprite2D" parent="`, 'parent'],
    ['a header cut before parent=', `${BODY}[node name="Sprite" type="Sprite2D" pare`, 'second-root'],
    ['a second line with no parent', `${BODY}[node name="Stray" type="Node2D"]\n`, 'second-root'],
    ['a name that is not in quotes', `${BODY}[node name=Stray type="Node2D" parent="."]\n`, 'name'],
  ];
  for (const [what, text, reason] of cases) {
    const s = parseScene(text);
    assert.deepEqual(s.brokenNodes.map((b) => b.reason), [reason], what);
    assert.deepEqual(s.nodes.map((n) => n.name), ['Main', 'Player'], `${what}: the tree holds the nodes that could be placed`);
    for (const n of s.nodes) for (const key of ['name', 'type', 'parent']) assert.ok(n[key] === null || typeof n[key] === 'string', `${what}: ${key} is a string or null`);
  }
  const whole = parseScene(BODY);
  assert.equal(whole.brokenNodes.length, 0, 'a whole scene sets nothing apart');
  assert.equal(whole.root.attrs.get('name').value, 'Main');
});

test('a scene cut off anywhere is one finding at most: no internal error, no half a value in a message', () => {
  const cuts = new Set();
  for (let at = 0; at <= PLAYER.length; at += 5) cuts.add(at);
  for (let at = PLAYER.length - 60; at <= PLAYER.length; at++) cuts.add(at);
  const trouble = [];
  for (const cut of cuts) {
    const { findings, internalErrors } = scanFiles({ 'project.godot': projectGodot('4.3', 'main.tscn'), 'main.tscn': PLAYER.slice(0, cut) });
    if (internalErrors.length) trouble.push(`cut at ${cut}: ${JSON.stringify(internalErrors[0])}`);
    for (const f of findings) if (/\[object Object\]|\bundefined\b|\bNaN\b/.test(f.message)) trouble.push(`cut at ${cut}: ${f.id} says "${f.message}"`);
  }
  assert.deepEqual(trouble, []);
});

test('a scene with a header and no node is one F001, not silence', () => {
  const { findings, internalErrors } = scanFiles({ 'project.godot': projectGodot('4.3', 'main.tscn'), 'main.tscn': '[gd_scene load_steps=1 format=3]\n' });
  assert.deepEqual(internalErrors, []);
  const f001 = findings.filter((f) => f.id === 'F001');
  assert.equal(f001.length, 1, 'the header alone earns one finding');
  assert.match(f001[0].message, /no root node/);
});

test('decodeValue reads strings, numbers, references and arrays', () => {
  assert.equal(decodeValue('"a\\"b"'), 'a"b');
  assert.equal(decodeValue('3'), 3);
  assert.equal(decodeValue('-1.5'), -1.5);
  assert.equal(decodeValue('true'), true);
  assert.deepEqual(decodeValue('["a", "b"]'), ['a', 'b']);
  assert.deepEqual(decodeValue('ExtResource("1_x")'), { ref: 'ExtResource', id: '1_x', legacyId: false });
  assert.deepEqual(decodeValue('Vector2(1, 2)'), { raw: 'Vector2(1, 2)' });
});
