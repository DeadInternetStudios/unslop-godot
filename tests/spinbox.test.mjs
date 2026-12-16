import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixFiles, projectGodot, scanFiles } from './harness.mjs';

function panel(version) {
  return {
    'project.godot': projectGodot(version, 'main.tscn'),
    'main.tscn': [
      '[gd_scene format=3]',
      '[ext_resource type="Script" path="res://main.gd" id="1"]',
      '[node name="Main" type="Control"]',
      'script = ExtResource("1")',
      '[node name="Gauge" type="SpinBox" parent="."]',
      'format = "α %.2f%"',
      '',
    ].join('\r\n'),
    'main.gd': [
      'extends Control',
      'func _ready() -> void:',
      '\t$Gauge.format = "%d%" # preserve this comment',
      '\tvar spinner := SpinBox.new()',
      '\tspinner.format = "%f%"',
      '\tspinner.free()',
      '',
    ].join('\r\n'),
  };
}

test('U011 checks the saved property, the node path and the constructor only on 4.8', () => {
  const before = scanFiles(panel('4.7.2'));
  assert.deepEqual(before.internalErrors, []);
  assert.ok(before.findings.some((f) => f.id === 'V010'));
  assert.ok(!before.findings.some((f) => f.id === 'U011'));
  const after = scanFiles(panel('4.8'));
  assert.deepEqual(after.internalErrors, []);
  assert.deepEqual(after.findings.map((f) => [f.id, f.file, f.line]), [
    ['U011', 'main.gd', 3], ['U011', 'main.gd', 5], ['U011', 'main.tscn', 6],
  ]);
});

test('only review adds the missing percent sign and preserves other bytes', () => {
  const files = panel('4.8');
  assert.deepEqual(fixFiles(files).after, files);
  const review = fixFiles(files, { tiers: ['auto', 'review'] });
  assert.equal(review.after['main.gd'], files['main.gd'].replaceAll('%"', '%%"'));
  assert.equal(review.after['main.tscn'], files['main.tscn'].replace('%"', '%%"'));
  assert.deepEqual(review.leftovers, []);
  assert.deepEqual(review.second.files, []);
});
