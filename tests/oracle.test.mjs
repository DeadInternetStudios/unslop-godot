// Reading what the engine prints when it loads scripts. No engine runs here.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lib } from './helpers.mjs';

const { parseOracleOutput, plain } = await lib('engine/oracle.mjs');

const PLAIN = `@@UNSLOP_FILE@@ res://a.gd
SCRIPT ERROR: Parse Error: Cannot infer the type of "t" variable because the value doesn't have a set type.
          at: GDScript::reload (res://a.gd:3)
ERROR: Failed to load script "res://a.gd" with error "Parse error".
   at: load (modules/gdscript/gdscript_resource_format.cpp:46)
@@UNSLOP_UNLOADED@@ res://a.gd
@@UNSLOP_DONE@@
`;

// 4.2.2 writes the same lines with colour codes even when the output is a pipe.
const COLOURED = PLAIN
  .replace('SCRIPT ERROR: Parse Error:', '\x1b[1;35mSCRIPT ERROR:\x1b[0;95m Parse Error:')
  .replace('          at: GDScript::reload (res://a.gd:3)', '\x1b[0;90m          at: GDScript::reload (res://a.gd:3)\x1b[0m');

test('an error line is read with its file, line and message', () => {
  const r = parseOracleOutput(PLAIN);
  assert.deepEqual(r.errors, [{ file: 'a.gd', line: 3, message: 'Cannot infer the type of "t" variable because the value doesn\'t have a set type.' }]);
  assert.deepEqual(r.unloaded, ['a.gd']);
  assert.equal(r.finished, true);
});

test('colour codes do not hide an error (4.2.2 prints them into a pipe)', () => {
  assert.ok(COLOURED.includes('\x1b['));
  assert.deepEqual(parseOracleOutput(COLOURED), parseOracleOutput(PLAIN));
  assert.equal(plain(COLOURED), plain(PLAIN));
});

test('an autoload name the check cannot know is set aside with its reason', () => {
  const out = 'SCRIPT ERROR: Parse Error: Identifier "Game" not declared in the current scope.\n          at: GDScript::reload (res://b.gd:7)\n';
  const r = parseOracleOutput(out, { autoloads: new Set(['Game']) });
  assert.equal(r.errors.length, 0);
  assert.match(r.suppressed[0].reason, /Game is an autoload/);
});

test('a script that fails to load only because it names an autoload adds no failure line of its own', () => {
  const out = [
    '@@UNSLOP_FILE@@ res://c.gd',
    'SCRIPT ERROR: Parse Error: Identifier "Game" not declared in the current scope.',
    '          at: GDScript::reload (res://c.gd:4)',
    'ERROR: Failed to load script "res://c.gd" with error "Compilation failed".',
    '   at: load (modules/gdscript/gdscript_resource_format.cpp:46)',
    '@@UNSLOP_UNLOADED@@ res://c.gd',
    '@@UNSLOP_FILE@@ res://d.gd',
    'ERROR: Failed to load script "res://c.gd" with error "Compilation failed".',
    '   at: load (modules/gdscript/gdscript_resource_format.cpp:46)',
    '@@UNSLOP_DONE@@',
    '',
  ].join('\n');
  const r = parseOracleOutput(out, { autoloads: new Set(['Game']) });
  assert.equal(r.errors.length, 0);
  assert.equal(r.suppressed.length, 1);
  assert.deepEqual(r.problems, [], 'neither the line under c.gd nor the one that came out under d.gd');
});

test('a failed load with no error behind it is still reported', () => {
  const out = '@@UNSLOP_FILE@@ res://e.gd\nERROR: Failed to load script "res://e.gd" with error "Compilation failed".\n   at: load (modules/gdscript/gdscript_resource_format.cpp:46)\n@@UNSLOP_DONE@@\n';
  const r = parseOracleOutput(out, { autoloads: new Set(['Game']) });
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0].message, /Failed to load script "res:\/\/e\.gd"/);
});
