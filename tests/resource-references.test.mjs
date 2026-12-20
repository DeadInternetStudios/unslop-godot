import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, scanFiles } from './harness.mjs';

test('F002 ignores comments and string content but checks references in containers', () => {
  const scene = [
    '[gd_scene format=3]',
    '[node name="Root" type="Label"]',
    '; Previous texture: ExtResource("retired")',
    'text = "Example: SubResource(3)"',
    'metadata/refs = ["ExtResource(8)", ExtResource("absent")]',
    'metadata/actual = SubResource("missing")',
    'metadata/quote = "An \\"example\\" of SubResource(2)"',
    'metadata/dict = {"hint": "ExtResource(99)", "val": SubResource(12)}',
  ].join('\n');
  const result = scanFiles({ 'project.godot': projectGodot('4.3', 'a.tscn'), 'a.tscn': scene }, { only: ['F002'] });
  assert.deepEqual(result.internalErrors, []);
  assert.deepEqual(result.findings.map(f => f.line), [5, 6, 8]);
});
