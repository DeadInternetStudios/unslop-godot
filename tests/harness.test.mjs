// The harness has to be able to fail, or a green run means nothing.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareMarks, scanFiles, stripMarkers, projectGodot } from './harness.mjs';

test('markers are read and removed in scripts, scenes and shaders', () => {
  assert.deepEqual(stripMarkers('var a = None  #~ A003\nx\n', '.gd'), { text: 'var a = None\nx\n', marks: [{ line: 1, id: 'A003' }] });
  assert.deepEqual(stripMarkers('a = 1 ;~ V009, V008\n', '.tscn').marks, [{ line: 1, id: 'V009' }, { line: 1, id: 'V008' }]);
  assert.deepEqual(stripMarkers('shader_type spatial; //~ H001\r\n', '.gdshader').text, 'shader_type spatial;\r\n');
  assert.deepEqual(stripMarkers('# a comment about #~ nothing\n', '.gd').marks, []);
});

test('a missing finding is reported', () => {
  assert.deepEqual(compareMarks([{ file: 'a.gd', line: 3, id: 'V001' }], []), ['missing V001 at a.gd:3']);
});

test('an unexpected finding is reported', () => {
  const problems = compareMarks([], [{ file: 'a.gd', line: 3, id: 'V002', message: 'm' }]);
  assert.deepEqual(problems, ['unexpected V002 at a.gd:3: m']);
});

test('two findings on one line need two markers', () => {
  const found = [{ file: 'a.gd', line: 1, id: 'V003', message: 'm' }, { file: 'a.gd', line: 1, id: 'V003', message: 'm' }];
  assert.equal(compareMarks([{ file: 'a.gd', line: 1, id: 'V003' }], found).length, 1);
  assert.equal(compareMarks([{ file: 'a.gd', line: 1, id: 'V003' }, { file: 'a.gd', line: 1, id: 'V003' }], found).length, 0);
});

test('switching a rule off makes its fixture fail', () => {
  const files = { 'project.godot': projectGodot('4.3'), 'a.gd': 'extends KinematicBody2D\n' };
  const on = scanFiles(files);
  assert.deepEqual(compareMarks([{ file: 'a.gd', line: 1, id: 'V001' }], on.findings), []);
  const off = scanFiles(files, { skip: ['V001'] });
  assert.deepEqual(compareMarks([{ file: 'a.gd', line: 1, id: 'V001' }], off.findings), ['missing V001 at a.gd:1']);
});
