// The expanded scene tree: what an instanced scene brings with it, the Process Mode a node ends
// up with, and where a `[connection]` points once the scene is part of a bigger one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { effectiveProcessMode, relativePath } = await lib('project/scene-tree.mjs');

const MENU = `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://menu.gd" id="1_menu"]

[node name="Menu" type="Control"]
script = ExtResource("1_menu")

[node name="Panel" type="Panel" parent="."]

[node name="Resume" type="Button" parent="Panel"]

[connection signal="pressed" from="Panel/Resume" to="." method="_on_resume"]
`;

const MAIN = `[gd_scene load_steps=2 format=3]

[ext_resource type="PackedScene" path="res://menu.tscn" id="1_menu"]

[node name="Main" type="Node2D"]

[node name="Hud" type="CanvasLayer" parent="."]
process_mode = 3

[node name="Menu" parent="Hud" instance=ExtResource("1_menu")]

[node name="Menu2" parent="." instance=ExtResource("1_menu")]

[node name="Menu3" parent="." instance=ExtResource("1_menu")]
process_mode = 2

[node name="Odd" type="Node" parent="."]
process_mode = 7
`;

const files = { 'project.godot': 'config_version=5\n', 'menu.tscn': MENU, 'menu.gd': 'extends Control\n', 'main.tscn': MAIN };

test('a node takes the Process Mode of the first node above it that sets one, and the top of the tree is pausable', () => {
  withProject(files, (project) => {
    const root = project.trees.tree('res://main.tscn').root;
    const at = (path) => project.trees.resolve(root, path).node;
    assert.equal(effectiveProcessMode(root), 1);
    assert.equal(effectiveProcessMode(at('Hud')), 3);
    assert.equal(effectiveProcessMode(at('Hud/Menu')), 3, 'an instance under an Always node follows it');
    assert.equal(effectiveProcessMode(at('Hud/Menu/Panel/Resume')), 3);
    assert.equal(effectiveProcessMode(at('Menu2/Panel/Resume')), 1, 'an instance under the pausable root is pausable');
    assert.equal(effectiveProcessMode(at('Menu3/Panel/Resume')), 2, 'what the instance node sets reaches what is inside it');
  });
});

test('a Process Mode the scene writes in a form this cannot read leaves the answer unknown', () => {
  withProject(files, (project) => {
    const root = project.trees.tree('res://main.tscn').root;
    assert.equal(effectiveProcessMode(project.trees.resolve(root, 'Odd').node), null);
  });
});

test('a connection stays attached to its target in every copy of the scene, with the path to the emitter', () => {
  withProject(files, (project) => {
    const { trees } = project;
    const inMenu = trees.tree('res://menu.tscn').root;
    assert.deepEqual(inMenu.connectionsIn.map((c) => [c.signal, c.method, c.rel, c.scene, c.line]), [['pressed', '_on_resume', 'Panel/Resume', 'res://menu.tscn', 12]]);
    const copy = trees.resolve(trees.tree('res://main.tscn').root, 'Hud/Menu').node;
    assert.deepEqual(copy.connectionsIn.map((c) => c.rel), ['Panel/Resume']);
    assert.equal(trees.resolve(copy, copy.connectionsIn[0].rel).node.name, 'Resume');
  });
});

test('relativePath leads from one node to another, up through ".." where it has to', () => {
  withProject(files, (project) => {
    const root = project.trees.tree('res://menu.tscn').root;
    const panel = project.trees.resolve(root, 'Panel').node;
    const resume = project.trees.resolve(root, 'Panel/Resume').node;
    assert.equal(relativePath(root, root), '.');
    assert.equal(relativePath(root, resume), 'Panel/Resume');
    assert.equal(relativePath(resume, root), '../..');
    assert.equal(relativePath(resume, panel), '..');
    assert.equal(relativePath(panel, resume), 'Resume');
    const other = project.trees.tree('res://main.tscn').root;
    assert.equal(relativePath(root, other), null, 'nodes of two different trees have no path between them');
  });
});

test('a scene that another scene instances is known as instanced, the one that holds it is not', () => {
  withProject(files, (project) => {
    const set = project.trees.instancedScenes();
    assert.equal(set.has('res://menu.tscn'), true);
    assert.equal(set.has('res://main.tscn'), false);
  });
});
