// T027 names what Godot refuses as a class name. Which names are engine classes depends on the
// project's Godot version, and what an autoload is depends on project.godot: both need a project
// of their own, so they are tested here and the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, scanFiles } from './harness.mjs';

const scan = (files) => scanFiles(files, { only: ['T027'] }).findings;

test('T027 knows an engine class by the version of the project', () => {
  const script = 'class_name FoldableContainer\nextends Node\n';
  assert.equal(scan({ 'project.godot': projectGodot('4.2'), 'a.gd': script }).length, 0, 'FoldableContainer is a class of 4.5');
  assert.equal(scan({ 'project.godot': projectGodot('4.7'), 'a.gd': script }).length, 1);
});

test('T027 reports every script that shares a class_name, and says which others have it', () => {
  const found = scan({
    'project.godot': projectGodot('4.3'),
    'a.gd': 'class_name Thing\nextends Node\n',
    'b.gd': 'class_name Thing\nextends Node\n',
    'c.gd': 'class_name Thing\nextends Node\n',
  });
  assert.deepEqual(found.map((f) => f.file).sort(), ['a.gd', 'b.gd', 'c.gd']);
  assert.match(found.find((f) => f.file === 'a.gd').message, /`b\.gd`, `c\.gd`/);
});

test('T027 does not treat a class_name that is unique as a clash', () => {
  const found = scan({
    'project.godot': projectGodot('4.3'),
    'a.gd': 'class_name Alpha\nextends Node\n',
    'b.gd': 'class_name Beta\nextends Node\n',
  });
  assert.deepEqual(found, []);
});

test('an ambiguous class_name is not resolved to either script', () => {
  const run = scanFiles({
    'project.godot': projectGodot('4.3'),
    'a.gd': 'class_name Thing\nextends Node\n\nvar health = 1\n',
    'b.gd': 'class_name Thing\nextends Node\n\nvar armor = 1\n',
    'c.gd': 'extends Thing\n\nvar health = 5\n',
  }, { only: ['T009'] });
  assert.deepEqual(run.findings, [], 'which Thing c.gd extends is unknown, so a clash with one of them is not claimed');
});

test('T027 deletes only the class_name from `class_name X extends Y` in an autoload', () => {
  const run = scanFiles({
    'project.godot': `${projectGodot('4.3')}\n[autoload]\n\nGame="*res://game.gd"\n`,
    'game.gd': 'class_name Game extends Node\n\nvar score = 0\n',
  }, { only: ['T027'] });
  assert.equal(run.findings.length, 1);
  const [edit] = run.findings[0].fix.edits;
  assert.deepEqual(edit && { start: edit.start, end: edit.end, text: edit.text }, { start: 0, end: 'class_name Game '.length, text: '' });
});

test('T027 offers no edit when the autoload name is on another script', () => {
  const run = scanFiles({
    'project.godot': `${projectGodot('4.3')}\n[autoload]\n\nMusic="*res://music_real.gd"\n`,
    'music_real.gd': 'extends Node\n',
    'music.gd': 'class_name Music\nextends Node\n',
  }, { only: ['T027'] });
  assert.equal(run.findings.length, 1);
  assert.equal(run.findings[0].file, 'music.gd');
  assert.equal(run.findings[0].fix.edits, undefined);
});
