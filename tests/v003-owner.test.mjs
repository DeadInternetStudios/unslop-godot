// V003 says "Godot 4 calls it X" only for the class that had the old name. The engine's converter table
// lists `set_speed` for InputEventMouseMotion. A model that writes `bullet.set_speed(320)` on an Area2D
// invented a method, and `set_velocity` is not what it meant. The scan used to answer with the rename anyway.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { runCli } from './helpers.mjs';

const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const CONFIG = `config_version=5

[application]
config/features=PackedStringArray("4.2")
`;

const scene = (type) => `[gd_scene format=3]\n\n[node name="Root" type="${type}"]\n`;

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-owner-'));
  dirs.push(root);
  writeFileSync(join(root, 'project.godot'), CONFIG);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

const v003 = async (root) => JSON.parse((await runCli(['scan', root, '--json'])).out).findings.filter((f) => f.rule === 'V003');

const MAIN = (calls) => [
  'extends Node2D',
  '',
  'const Bullet = preload("res://bullet.tscn")',
  'const Body = preload("res://body.tscn")',
  '',
  'func _ready() -> void:',
  '\tvar bullet = Bullet.instantiate()',
  '\tvar body = Body.instantiate()',
  ...calls.map((c) => `\t${c}`),
  '',
].join('\n');

const FILES = { 'bullet.tscn': scene('Area2D'), 'body.tscn': scene('RigidBody2D') };

test('a name that belonged to another class is not renamed on an Area2D instance', async () => {
  const found = await v003(project({ ...FILES, 'main.gd': MAIN(['bullet.set_speed(320.0)']) }));
  assert.deepEqual(found, []);
});

test('the same name is not renamed on a RigidBody2D instance either', async () => {
  const found = await v003(project({ ...FILES, 'main.gd': MAIN(['body.set_speed(1.0)']) }));
  assert.deepEqual(found, []);
});

test('a rename of the receiver\'s own class still fires, and says how sure it is', async () => {
  const found = await v003(project({ ...FILES, 'main.gd': MAIN(['body.add_force(Vector2.ONE)']) }));
  assert.equal(found.length, 1);
  assert.match(found[0].message, /^`add_force` is the Godot 3 name; Godot 4 calls it `apply_force`\.$/);
  assert.equal(found[0].confidence, 'medium');
});

test('an instance of a scene whose root cannot have the old name is left alone', async () => {
  const found = await v003(project({ ...FILES, 'main.gd': MAIN(['bullet.add_force(Vector2.ONE)']) }));
  assert.deepEqual(found, []);
});
