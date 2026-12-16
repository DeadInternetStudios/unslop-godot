import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

function findings(files, { version = '4.8', godot, onlyFiles } = {}) {
  return withProject({ 'project.godot': projectGodot(version), ...files }, (project) => {
    const result = scanProject(project, { only: ['V014', 'V016'], files: onlyFiles });
    assert.deepEqual(result.internalErrors, []);
    return result.findings;
  }, { godot });
}

test('Godot 4.8 changes follow the scan target, even on a 4.7.2 project', () => {
  const files = {
    'base.gd': 'class_name ShipBase\nextends CharacterBody3D\n',
    'pilot.gd': 'extends ShipBase\nfunc _enter_world():\n\tpass\n',
    'factory.gd': 'extends RefCounted\nfunc check():\n\treturn ClassDB.can_instantiate(&"ShipBase")\n',
  };
  assert.deepEqual(findings(files, { version: '4.7.2' }), []);
  assert.deepEqual(findings(files, { godot: '4.7' }), []);
  const hits = findings(files, { version: '4.7.2', godot: '4.8' });
  assert.deepEqual(hits.map((f) => [f.id, f.file, f.line, f.fix.tier]), [
    ['V016', 'factory.gd', 3, 'manual'], ['V014', 'pilot.gd', 2, 'manual'],
  ]);
  assert.equal(hits[0].facts.script, 'base.gd');
  assert.equal(hits[1].facts.native, 'CharacterBody3D');
  assert.equal(hits[1].facts.notification, 'NOTIFICATION_ENTER_WORLD');
});

test('V014 resolves each inner class separately, including script paths', () => {
  const hits = findings({
    'base.gd': 'extends MeshInstance3D\n',
    'scene.gd': `extends Node2D
class Unrelated extends Node:
	func _exit_world(): pass
class Effect extends "res://base.gd":
	func _exit_world(): print("_exit_world")
class Unresolved extends MissingType:
	func _exit_world(): pass
class Helper extends Node3D:
	func _exit_world(): pass
	func _ready(): call_deferred("_exit_world")
`,
  });
  assert.deepEqual(hits.map((f) => [f.line, f.facts.notification]), [[5, 'NOTIFICATION_EXIT_WORLD']]);
});

test('V014 leaves explicit callers and scene connections alone even on a single-file scan', () => {
  const files = {
    'ship.gd': 'class_name Vessel\nextends Node3D\nfunc _enter_world(): pass\nfunc _exit_world(): pass\n',
    'helper.gd': 'extends Node\nfunc load_ship(ship: Vessel):\n\tship._enter_world()\n',
    'level.tscn': `[gd_scene format=3]

[ext_resource type="Script" path="res://ship.gd" id="1"]

[node name="Ship" type="Node3D"]
script = ExtResource("1")

[connection signal="tree_exiting" from="." to="." method="_exit_world"]
`,
  };
  const filter = { onlyFiles: ['ship.gd'] };
  assert.deepEqual(findings(files, filter), []);
  delete files['helper.gd'];
  assert.deepEqual(findings(files, filter).map((f) => f.facts.callback), ['_enter_world']);
});

test('V014 keeps a single notification handler for an overridden method', () => {
  const files = {
    'base.gd': 'class_name ShipBase\nextends Node3D\nfunc _enter_world(): pass\n',
    'child.gd': 'extends ShipBase\nfunc _enter_world(): print("register")\n',
  };
  const [child] = findings(files, { onlyFiles: ['child.gd'] });
  assert.equal(child.facts.dispatchIn, 'ShipBase');
  files['base.gd'] += 'func _notification(what):\n\tif what == NOTIFICATION_ENTER_WORLD: _enter_world()\n';
  assert.deepEqual(findings(files), []);
});

test('V016 checks resolved script names, leaving shadowed receivers, locals and duplicates alone', () => {
  const files = {
    'type.gd': 'class_name Vehicle\nextends Node3D\nconst TYPE := "Vehicle"\n',
    'factory.gd': `extends RefCounted
const TYPE := "Vehicle"
func check():
	const TYPE := "Node"
	print(ClassDB.can_instantiate(TYPE))
	print(ClassDB.can_instantiate(Vehicle.TYPE))
func custom(ClassDB):
	print(ClassDB.can_instantiate("Vehicle"))
`,
  };
  assert.deepEqual(findings(files).map((f) => [f.file, f.line, f.facts.className]), [['factory.gd', 6, 'Vehicle']]);
  assert.deepEqual(findings({ ...files, 'duplicate.gd': files['type.gd'] }), []);
});
