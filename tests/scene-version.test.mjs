import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { FIXTURES, lib } from './helpers.mjs';
import { loadFixture, projectGodot, withProject } from './harness.mjs';

const { scanProject } = await lib('engine/scan.mjs');

function scan(godot, files, only = ['V010', 'V011']) {
  return withProject({ 'project.godot': projectGodot(godot), ...files }, (project) => {
    const { findings, internalErrors } = scanProject(project, { only });
    assert.deepEqual(internalErrors, []);
    return findings;
  }, { godot });
}

test('the same files under the two engines in tools/probes/scene-version.gd', () => {
  const { files } = loadFixture(join(FIXTURES, 'rules/V010/bad-serialized'));
  const hits = scan('4.7.2', files, ['V010']);
  assert.deepEqual(hits.map((f) => [f.facts.symbol, f.severity]), [
    ['VisualShaderGroup', 'error'],
    ['VisualShaderGroup', 'error'],
    ['Label.resize_font_to_fit', 'warning'],
    ['Trail3D', 'error'],
    ['StandardMaterial3D.particles_anim_enabled', 'warning'],
    ['Theme.set_sound', 'warning'],
    ['Control.add_theme_sound_override', 'warning'],
  ]);
  for (const f of hits) {
    assert.equal(f.facts.addedIn, '4.8');
    assert.equal(f.fix.tier, 'manual');
    assert.equal(f.fix.edits, undefined);
    const saved = files[f.file].slice(...f.range);
    assert.equal(saved, f.facts.property ?? `"${f.facts.symbol}"`);
  }
  assert.deepEqual(scan('4.8', files), []);
});

test('V011 checks stored properties independently of V010 and leaves the original release alone', () => {
  const { files } = loadFixture(join(FIXTURES, 'rules/V011/bad-serialized'));
  assert.deepEqual(scan('4.0', files), []);
  const hits = scan('4.8', files, ['V011']);
  assert.deepEqual(hits.map((f) => [f.facts.symbol, f.facts.removedIn]), [['NavigationAgent3D.ignore_y', '4.1']]);
});

test('internal and legacy storage survives class reference changes in the official demos', () => {
  const files = {
    'animations.tres': '[gd_resource type="AnimationLibrary" format=3]\n[resource]\n_data = {}\n',
    'blend.tres': '[gd_resource type="AnimationNodeBlendSpace2D" format=3]\n[resource]\ntriangles = PackedInt32Array()\n',
    'old.tres': '[gd_resource type="Environment" format=2]\n[resource]\nfog_depth_begin = 0.0\n',
  };
  assert.deepEqual(scan('4.2', files), []);
  assert.deepEqual(scan('4.8', files), []);
});

test('a scripted Label can still use a native 4.8 property unless the script supplies it', () => {
  const scene = '[gd_scene format=3]\r\n[ext_resource type="Script" path="res://score.gd" id="1"]\r\n[node name="Score" type="Label"]\r\nscript = ExtResource("1")\r\n  resize_font_to_fit = true\r\n';
  const check = (files) => scan('4.7', { 'hud.tscn': scene, ...files });
  const hits = check({ 'score.gd': 'extends Label\n' });
  assert.deepEqual(hits.map((f) => [f.line, f.col]), [[5, 3]]);
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ 'score.gd': 'extends Label\nfunc _set(key, value):\n\treturn true\n' }), []);
  assert.deepEqual(check({ 'score.gd': 'extends "res://base.gd"\n', 'base.gd': 'extends Label\n@export var resize_font_to_fit := false\n' }), []);
});

test('loader hints, unknown classes, metadata, theme colors and custom data do not name native APIs', () => {
  const files = {
    'hud.tscn': `[gd_scene format=3]
[ext_resource type="VisualShaderGroup" id="1" path="res://group.tres"]
[node name="UI" type="Label"]
metadata/resize_font_to_fit = true
text = "resize_font_to_fit"
theme_override_colors/font_color = Color(1, 0, 0)
[node name="Plugin" type="CustomWidget" parent="."]
theme_override_sounds/pressed_sound = null
[node name="Scene" type="Node" parent="."]
theme_override_sounds/pressed_sound = null
`,
    'group.tres': '[gd_resource type="Resource" format=3]\n[resource]\nButton/sounds/hover_sound = null\n',
  };
  assert.deepEqual(scan('4.7', files), []);
  const unavailable = { 'root.tscn': '[gd_scene format=3]\n[node name="FX" type="Trail3D"]\n' };
  assert.deepEqual(scan('4.7', { ...unavailable, 'custom.gd': 'class_name Trail3D\nextends Node3D\n' }), []);
  assert.deepEqual(scan('4.7', { ...unavailable, 'custom.gdextension': '' }), []);
  assert.deepEqual(scan('4.7', { ...unavailable, 'custom.cs': 'public partial class Trail3D : Node3D {}' }), []);
  assert.equal(scan('4.7', { ...unavailable, 'custom.cs': 'public partial class World : Node3D {}' }).length, 1);
});
