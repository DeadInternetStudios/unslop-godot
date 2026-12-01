// A line that does not parse must not make the lines after it look wrong.
// The scanner reads past syntax errors, so a name declared on a broken line still has to be known.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, scanFiles } from './harness.mjs';

const scan = (src, godot = '4.3') => scanFiles({ 'project.godot': projectGodot(godot), 'a.gd': src }).findings;
const only = (findings, id) => findings.filter((f) => f.id === id);

test('a local declared on a line that did not parse is known on the lines after it', () => {
  const src = [
    'extends Node',
    '',
    'func _ready():',
    '\tvar half = 10 // 3',
    '\tvar squares = [i * i for i in range(5)]',
    '\tprint(squares, half)',
    '',
  ].join('\n');
  const found = scan(src);
  assert.ok(only(found, 'A003').length >= 2, 'the broken lines themselves are still reported');
  assert.deepEqual(only(found, 'A001'), []);
});

test('a constant on a broken line is known too', () => {
  const src = ['extends Node', '', 'func _ready():', '\tconst LIMIT = 10 // 3', '\tprint(LIMIT)', ''].join('\n');
  assert.deepEqual(only(scan(src), 'A001'), []);
});

test('the loop variable of a broken for line is known inside its block', () => {
  const src = [
    'extends Node',
    '',
    'func _ready():',
    '\tfor item in [x * 2 for x in range(3)]:',
    '\t\tprint(item)',
    '',
  ].join('\n');
  assert.deepEqual(only(scan(src), 'A001'), []);
});

test('a name that nothing declares is still reported when the file is otherwise sound', () => {
  const src = ['extends Node', '', 'func _ready():', '\tvar a = 1', '\tprint(a, missing_name)', ''].join('\n');
  assert.equal(only(scan(src), 'A001').length, 1);
});
