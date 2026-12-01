// Code that is deprecated, and not broken, gets advice and never an edit. See spec 16.4.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixFiles, projectGodot, scanFiles } from './harness.mjs';

const files = (src, godot = '4.3') => ({ 'project.godot': projectGodot(godot), 'a.gd': src });

test('a deprecated class that still works is advised about, as advisory, and left alone', () => {
  const src = [
    'extends Node2D',
    '',
    '@onready var map: TileMap = $TileMap',
    '',
    'func _ready():',
    '\tmap.set_cell(0, Vector2i(1, 1), 0, Vector2i(0, 0))',
    '',
  ].join('\n');
  const found = scanFiles(files(src)).findings;
  assert.deepEqual(found.map((f) => [f.id, f.severity]), [['V012', 'advisory']]);
  assert.equal(fixFiles(files(src), { tiers: ['auto', 'review'] }).after['a.gd'], src, 'no tier may rewrite it');
});

test('a deprecated name that the engine still accepts is advised about and left alone', () => {
  const src = ['extends Node', '', '@onready var anim: AnimationPlayer = $AnimationPlayer', '', 'func _ready():', '\tanim.playback_process_mode = 1', ''].join('\n');
  const found = scanFiles(files(src)).findings;
  assert.ok(found.every((f) => f.severity === 'advisory'), found.map((f) => `${f.id} ${f.severity}`).join(', '));
  assert.equal(fixFiles(files(src), { tiers: ['auto', 'review'] }).after['a.gd'], src);
});
