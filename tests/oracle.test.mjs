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
