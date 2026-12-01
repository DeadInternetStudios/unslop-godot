// The generated facts must reproduce what the spec measured by hand.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { SKILL, lib } from './helpers.mjs';

const { Facts } = await lib('facts.mjs');
const manifest = JSON.parse(readFileSync(join(SKILL, 'facts', 'manifest.json'), 'utf8'));
const facts = Facts.load({ target: '4.7' });

// Symbols (classes, members, signals, constants, annotations) and deprecated ones, per stable release.
const SPEC_COUNTS = {
  '4.0': [18194, 0],
  '4.1': [18645, 0],
  '4.2': [19321, 0],
  '4.3': [20767, 189],
  '4.4': [21970, 221],
  '4.5': [23001, 240],
  '4.6': [23633, 270],
  '4.7': [24402, 480],
};

for (const [version, [symbols, deprecated]] of Object.entries(SPEC_COUNTS)) {
  test(`symbol count of ${version}-stable matches the spec`, () => {
    const row = manifest.counts.find((c) => c.version === version);
    assert.ok(row, `no counts for ${version}`);
    assert.equal(row.symbols, symbols);
    assert.equal(row.deprecated, deprecated);
  });
}

// The sample answers of spec section 11.1: [symbol, expected]. `null` means no version has it.
const ANSWERS = [
  ['PhysicsBody2D.get_gravity', { addedIn: '4.3' }],
  ['TileMapLayer', { addedIn: '4.3' }],
  ['TileMap', { addedIn: '4.0', deprecatedIn: '4.3', note: /TileMapLayer/ }],
  ['ParallaxBackground', { addedIn: '4.0', deprecatedIn: '4.5', note: /Parallax2D/ }],
  ['Node.get_rpc_config', { addedIn: '4.4', removedAfter: '4.4' }],
  ['Node.get_node_rpc_config', { addedIn: '4.5' }],
  ['RichTextLabel.UPDATE_WIDTH_IN_PERCENT', { addedIn: '4.2', removedAfter: '4.6' }],
  ['RichTextLabel.UPDATE_WIDTH_UNIT', { addedIn: '4.7' }],
  ['String.is_valid_identifier', { addedIn: '4.0', deprecatedIn: '4.4', note: /is_valid_ascii_identifier/ }],
  ['@GDScript.@abstract', { addedIn: '4.5' }],
  ['@GDScript.@export_tool_button', { addedIn: '4.4' }],
  ['AwaitTweener', { addedIn: '4.7' }],
  ['Tween.set_ignore_time_scale', { addedIn: '4.4' }],
  // the spec says 4.1, the first minor release that has it; the patch-level facts show it was backported to 4.0.3
  ['Node.is_node_ready', { addedIn: '4.0.3' }],
  ['CanvasItem.update', null],
  ['Vector2.normalize', null],
  ['Dictionary.items', null],
];

for (const [symbol, expected] of ANSWERS) {
  test(`lookup ${symbol}`, () => {
    const h = facts.history(symbol);
    if (expected === null) {
      assert.equal(h.known, false, `${symbol} should not exist in any version`);
      return;
    }
    assert.equal(h.known, true, `${symbol} is unknown`);
    for (const [key, want] of Object.entries(expected)) {
      if (want instanceof RegExp) assert.match(String(h[key]), want, key);
      else assert.equal(h[key], want, key);
    }
  });
}

test('the bundled facts are small enough to ship in a skill', () => {
  assert.ok(manifest.symbols.bytesGzip < 400 * 1024, `${manifest.symbols.bytesGzip} bytes gzipped`);
});

test('every version has a source commit', () => {
  for (const v of manifest.versions) assert.match(manifest.sourceCommits[v.tag], /^[0-9a-f]{40}$/, v.tag);
});

// Godot 3 class names the engine still creates in a scene (ClassDB::add_compatibility_class).
test('an old class name that has an alias says which class the engine creates', () => {
  const f = Facts.load({ target: '4.3' });
  assert.equal(f.compatClass('KinematicBody2D'), 'CharacterBody2D');
  assert.equal(f.compatClass('Sprite'), 'Sprite2D');
  assert.equal(f.compatClass('Spatial'), 'Node3D');
  assert.equal(f.compatClass('CharacterBody2D'), null);
  assert.equal(f.compatClass('NoSuchClass'), null);
});

test('the alias table covers every minor version the facts cover', () => {
  const compat = JSON.parse(readFileSync(join(SKILL, 'facts', 'compat_classes.json'), 'utf8'));
  assert.deepEqual(compat.versions, manifest.versions.map((v) => v.tag.replace(/^(\d+\.\d+).*$/, '$1')).filter((v, i, all) => all.indexOf(v) === i));
  for (const minor of compat.versions) assert.match(compat.tags[minor].commit, /^[0-9a-f]{40}$/, minor);
});

test('a version newer than the table uses its last minor', () => {
  assert.equal(Facts.load({ target: '4.9' }).compatClass('KinematicBody2D'), 'CharacterBody2D');
});
