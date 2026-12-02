// What the Godot 3.6 names file says, and the advice written for the names Godot 4 dropped.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, scanFiles } from './harness.mjs';
import { lib, ROOT } from './helpers.mjs';

const { unknownGodot4Names } = await import(`${ROOT}/tools/lib/godot4-names.mjs`);

const { Facts } = await lib('facts.mjs');
const { lookup } = await lib('lookup.mjs');
const { ADVICE_ROWS } = await lib('rules/godot3-advice.mjs');
const { godot3Classes, loadRenames } = await lib('rules/renames-data.mjs');

const facts = Facts.load();
const g3 = facts.godot3;

const scan = (src, godot = '4.3') => scanFiles({ 'project.godot': projectGodot(godot), 'a.gd': src }).findings;

test('the Godot 3 file is the 3.6 class reference, names only', () => {
  assert.equal(g3.tag, '3.6-stable');
  assert.match(g3.commit, /^[0-9a-f]{40}$/);
  assert.ok(Object.keys(g3.classes).length > 650);
  assert.ok(g3.hasClass('File') && g3.hasClass('KinematicBody2D') && g3.hasClass('@GDScript'));
  assert.deepEqual(g3.member('OS', 'window_size'), { owner: 'OS', kind: 'property' });
  assert.deepEqual(g3.member('OS', 'get_window_size'), { owner: 'OS', kind: 'method' }, 'a property accessor is a method a script can call');
  assert.deepEqual(g3.member('KinematicBody2D', 'is_on_floor'), { owner: 'KinematicBody2D', kind: 'method' });
  assert.deepEqual(g3.member('KinematicBody2D', 'get_name'), { owner: 'Node', kind: 'method' }, 'members of base classes count');
  assert.equal(g3.member('Node', 'not_a_thing'), null);
  assert.equal(g3.hasClass('constructor'), false, 'names that are also Object keys are not classes');
});

test('a Godot 4 class that was renamed is found under its Godot 3 name', () => {
  assert.deepEqual(godot3Classes(g3, 'CharacterBody2D', facts), ['KinematicBody2D']);
  assert.deepEqual(godot3Classes(g3, 'Node3D', facts), ['Spatial'], "the engine's table also sends TextFile and ARVRInterfaceGDNative to Node3D; they are not renames");
  assert.deepEqual(godot3Classes(g3, 'Camera2D', facts), ['Camera2D']);
  assert.deepEqual(godot3Classes(g3, 'Transform3D', facts), ['Transform']);
  assert.deepEqual(godot3Classes(g3, 'RefCounted', facts), ['Reference']);
});

/** Godot 4 name of a Godot 3 class: the engine's table, or the same name. */
function nameInGodot4(cls) {
  const { tables } = loadRenames();
  return (tables.class.get(cls) ?? tables.builtin_type.get(cls))?.high?.to ?? cls;
}

test('every advice row is about a name Godot 3.6 had and Godot 4 has in no version, apart from old names it only takes', () => {
  const problems = [];
  for (const { key } of ADVICE_ROWS) {
    const dot = key.indexOf('.');
    if (dot < 0) {
      if (!g3.hasClass(key)) problems.push(`${key}: not a Godot 3.6 class`);
      if (facts.classInfo(key)) problems.push(`${key}: Godot 4 still has this class`);
      continue;
    }
    const owner = key.slice(0, dot);
    const name = key.slice(dot + 1);
    if (!g3.member(owner, name)) { problems.push(`${key}: Godot 3.6 has no such member`); continue; }
    const cls = nameInGodot4(owner);
    if (!facts.classInfo(cls) && !cls.startsWith('@')) continue; // the class is gone too
    // A name the engine only takes for old projects (Label.align from 4.3) is not a member of the Godot 4 class.
    const h = facts.history(`${cls}.${name}`);
    if (h.known && !h.keptOnly) problems.push(`${key}: Godot 4 has ${cls}.${name} in some version`);
  }
  assert.deepEqual(problems, []);
});

test('every Godot 4 name an advice row tells the reader to use exists in Godot 4', () => {
  const problems = ADVICE_ROWS.flatMap(({ key, text }) => unknownGodot4Names(facts, text, key));
  assert.deepEqual(problems, []);
});

test('V013 says a name is Godot 3, not invented, and what to write instead', () => {
  const src = [
    'extends Node2D',
    '',
    'func _ready():',
    '\tvar f = File.new()',
    '\tOS.window_fullscreen = true',
    '\tvar thing = OS.window_wobble',
    '',
  ].join('\n');
  const found = scan(src);
  const v13 = found.filter((f) => f.id === 'V013');
  assert.deepEqual(v13.map((f) => f.line), [4, 5]);
  assert.match(v13[0].message, /`File` is a Godot 3 class that Godot 4 does not have/);
  assert.match(v13[0].fix.note, /^Open files with `FileAccess\.open/);
  assert.equal(v13[0].fix.tier, 'review');
  assert.match(v13[1].message, /`OS\.window_fullscreen` is a Godot 3 property/);
  assert.match(v13[1].fix.note, /get_window\(\)\.mode/);
  assert.ok(found.some((f) => f.id === 'A001' && f.line === 6), 'a name that was never real stays an unknown member');
  assert.ok(!found.some((f) => f.id === 'A001' && f.line <= 5), 'the Godot 3 lines are not also called unknown');
});

test('V013 gives way to a rename rule that speaks for the same spot', () => {
  const src = ['extends Node2D', '', 'func _ready():', '\tvar t = Tabs.new()', '\tprint(t)', ''].join('\n');
  const ids = scan(src).filter((f) => f.line === 4).map((f) => f.id);
  assert.deepEqual(ids, ['V001']);
});

test('V013 reaches a node found by path when the name exists nowhere in Godot 4', () => {
  const src = ['extends Node2D', '', 'func _ready():', '\t$AnimationPlayer.playback_speed = 2.0', '\t$Camera2D.smoothing_enabled = true', ''].join('\n');
  const found = scan(src);
  const speed = found.find((f) => f.line === 4);
  assert.equal(speed.id, 'V013');
  assert.match(speed.message, /`AnimationPlayer\.playback_speed` is a Godot 3 property/);
  assert.match(speed.fix.note, /speed_scale/);
  const smoothing = found.find((f) => f.line === 5);
  assert.equal(smoothing.id, 'V004', 'a rename the engine table knows is still a rename, even on a path receiver');
  assert.match(smoothing.message, /position_smoothing_enabled/);
});

test('a key of a dictionary is not a Godot 3 property', () => {
  const src = ['extends Node', '', 'func _ready():', '\tvar data = {"translation": 1, "align": 2}', '\tprint(data.translation, data.align)', ''].join('\n');
  assert.deepEqual(scan(src), []);
});

test('lookup knows Godot 3 names that have no Godot 4 rename', () => {
  const at = { facts: Facts.load({ target: '4.3' }) };
  const file = lookup('File', at);
  assert.equal(file.kind, 'godot3');
  assert.deepEqual(file.removedFrom, { owner: null, kind: 'class', tag: '3.6-stable' });
  assert.match(file.sentence, /FileAccess\.open/);
  const win = lookup('OS.window_size', at);
  assert.equal(win.kind, 'godot3');
  assert.match(win.sentence, /get_window\(\)\.size/);
  const bare = lookup('playback_speed', at);
  assert.equal(bare.kind, 'godot3');
  assert.match(bare.sentence, /Godot 3 property of AnimationPlayer/);
  assert.equal(lookup('definitely_made_up', at).kind, 'unknown');
});
