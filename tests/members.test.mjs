// T009 and T019 are errors Godot raises while it loads a script. What they must say depends on
// the project: its Godot version decides which members the engine class has, and its own
// warning settings decide whether a function that hides an engine method stops the script.
// Fixtures cover the plain cases; this file covers the cases that need a project of their own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, scanFiles } from './harness.mjs';

const withSettings = (version, lines) => `${projectGodot(version)}\n[debug]\n\n${lines}\n`;
const scan = (files, ids) => scanFiles(files, { only: ids }).findings;

const HIDES_METHOD = 'extends Node2D\n\nfunc get_name() -> String:\n\treturn "x"\n';

test('T019 is an error in a project that did not touch the warning', () => {
  const found = scan({ 'project.godot': projectGodot('4.3'), 'a.gd': HIDES_METHOD }, ['T019']);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
});

for (const [setting, severity] of [['0', 'warning'], ['1', 'warning'], ['2', 'error']]) {
  test(`T019 follows gdscript/warnings/native_method_override=${setting}`, () => {
    const project = withSettings('4.3', `gdscript/warnings/native_method_override=${setting}`);
    const found = scan({ 'project.godot': project, 'a.gd': HIDES_METHOD }, ['T019']);
    assert.equal(found.length, 1, 'the function still hides the engine method');
    assert.equal(found[0].severity, severity);
  });
}

test('T019 is a warning when the project turns every GDScript warning off', () => {
  const project = withSettings('4.3', 'gdscript/warnings/enable=false');
  const found = scan({ 'project.godot': project, 'a.gd': HIDES_METHOD }, ['T019']);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'warning');
});

test('T009 does not depend on the warning settings: the engine has no setting for it', () => {
  const project = withSettings('4.3', 'gdscript/warnings/enable=false');
  const found = scan({ 'project.godot': project, 'a.gd': 'extends Node2D\n\nvar position = Vector2.ZERO\n' }, ['T009']);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
});

test('T009 names the parent script when the clash is with a script, and finds it through a path', () => {
  const found = scan({
    'project.godot': projectGodot('4.3'),
    'base.gd': 'extends Node2D\n\nvar health = 10\n',
    'child.gd': 'extends "res://base.gd"\n\nvar health = 5\n',
  }, ['T009']);
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'child.gd');
  assert.match(found[0].message, /already declared in `base\.gd`/);
});

test('T009 follows a chain of scripts up to the member and up to the engine class', () => {
  const found = scan({
    'project.godot': projectGodot('4.3'),
    'a.gd': 'class_name A\nextends Node2D\n\nvar health = 10\n',
    'b.gd': 'class_name B\nextends A\n\nvar armor = 1\n',
    'c.gd': 'extends B\n\nvar health = 5\nvar rotation = 0.0\nvar fresh = 1\n',
  }, ['T009']);
  assert.deepEqual(found.map((f) => `${f.file}:${f.line}`).sort(), ['c.gd:3', 'c.gd:4']);
});

test('T009 stays quiet when a parent script cannot be found: the clash cannot be known', () => {
  const found = scan({
    'project.godot': projectGodot('4.3'),
    'a.gd': 'extends "res://missing.gd"\n\nvar position = Vector2.ZERO\n',
  }, ['T009']);
  assert.deepEqual(found, []);
});

test('T009 knows a member by the version of the project', () => {
  const body = 'extends Node\n\nvar physics_interpolation_mode = 1\n';
  assert.equal(scan({ 'project.godot': projectGodot('4.2'), 'a.gd': body }, ['T009']).length, 0, '4.2 has no such property');
  assert.equal(scan({ 'project.godot': projectGodot('4.4'), 'a.gd': body }, ['T009']).length, 1, '4.4 has it');
});

test('T009 does not offer to delete a declaration that holds a real starting value', () => {
  const run = scanFiles({ 'project.godot': projectGodot('4.3'), 'a.gd': 'extends CharacterBody2D\n\nvar velocity = Vector2(0, 50)\nvar rotation = 0.0\n' }, { only: ['T009'] });
  const [velocity, rotation] = run.findings;
  assert.equal(velocity.fix?.edits?.length ?? 0, 0, 'a starting velocity of (0, 50) is not the default');
  assert.equal(rotation.fix?.edits?.length, 1, 'a rotation of 0.0 is the default');
});

test('T009 does not offer to delete a declaration with an export or a getter', () => {
  const run = scanFiles({
    'project.godot': projectGodot('4.3'),
    'a.gd': 'extends Node2D\n\n@export var position = Vector2.ZERO\nvar rotation = 0.0:\n\tget:\n\t\treturn 1.0\n',
  }, { only: ['T009'] });
  assert.equal(run.findings.length, 2);
  for (const f of run.findings) assert.equal(f.fix?.edits?.length ?? 0, 0);
});
