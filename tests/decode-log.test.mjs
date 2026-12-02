// Reading what Godot printed: the messages in a text, and where each one happened.
// The formats are the engine's own (what a terminal and user://logs/godot.log hold), the editor's
// debugger and output panel, and a bare message, because that is what people paste.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lib } from './helpers.mjs';

const { parseLog, stripAnsi } = await lib('decode/log.mjs');

const ENGINE = `Godot Engine v4.7.2.stable.official.ed1daf0bf - https://godotengine.org

SCRIPT ERROR: Invalid call. Nonexistent function 'foo' in base 'Nil'.
          at: f (res://player.gd:5)
          GDScript backtrace (most recent call first):
              [0] f (res://player.gd:5)
              [1] _ready (res://main.gd:9)

ERROR: Node not found: "Label" (relative to "/root/Main").
   at: get_node (scene/main/node.cpp:1976)
   GDScript backtrace (most recent call first):
       [0] _ready (res://scripts/player.gd:4)
`;

test('a script error says where in its at: line, and the backtrace goes with it', () => {
  const [banner, script] = parseLog(ENGINE);
  assert.equal(banner.kind, 'text');
  assert.equal(script.kind, 'script-error');
  assert.equal(script.message, "Invalid call. Nonexistent function 'foo' in base 'Nil'.");
  assert.deepEqual(script.at, { func: 'f', file: 'res://player.gd', line: 5 });
  assert.deepEqual(script.frames.map((f) => `${f.func} ${f.file}:${f.line}`), ['f res://player.gd:5', '_ready res://main.gd:9']);
  assert.deepEqual(script.where, { file: 'res://player.gd', line: 5, function: 'f' });
  assert.equal(script.line, 3);
});

test('an engine error names a line of the engine, so the place is the first frame of the game\'s own script', () => {
  const entry = parseLog(ENGINE).find((e) => e.kind === 'error');
  assert.equal(entry.message, 'Node not found: "Label" (relative to "/root/Main").');
  assert.deepEqual(entry.at, { func: 'get_node', file: 'scene/main/node.cpp', line: 1976 });
  assert.deepEqual(entry.where, { file: 'res://scripts/player.gd', line: 4, function: '_ready' });
});

test('an error whose only place is the engine\'s own has no place in the game', () => {
  const [entry] = parseLog('ERROR: Parameter "data.tree" is null.\n   at: get_tree (scene/main/node.cpp:2197)\n');
  assert.equal(entry.where, null);
});

test('a message with two at: lines takes the place from the first one that is the game\'s: the engine\'s line may come first', () => {
  const [entry] = parseLog('ERROR: Node not found: "MissingNode" (relative to "/root/Attached").\n   at: get_node (scene/main/node.cpp:1877)\n   at: _ready (res://scripts/attached.gd:6)\n');
  assert.deepEqual(entry.at, { func: 'get_node', file: 'scene/main/node.cpp', line: 1877 }, 'the first at: line stays what the engine said');
  assert.deepEqual(entry.where, { file: 'res://scripts/attached.gd', line: 6, function: '_ready' });
  const [both] = parseLog('ERROR: x\n   at: get_node (scene/main/node.cpp:1877)\n   at: get_tree (scene/main/node.cpp:2197)\n');
  assert.equal(both.where, null, 'two lines of the engine are still no place in the game');
});

test('a function of the engine in the at: line (GDScript::reload) is not the game\'s function', () => {
  const [entry] = parseLog('SCRIPT ERROR: Parse Error: Unexpected identifier "print" in class body.\n          at: GDScript::reload (res://a.gd:2)\n');
  assert.deepEqual(entry.where, { file: 'res://a.gd', line: 2, function: null });
});

test('Godot 4.2 colours its messages even into a pipe, and the colours are not part of them', () => {
  const coloured = '\u001b[1;35mSCRIPT ERROR:\u001b[0;95m Invalid call. Nonexistent function \'foo\' in base \'Nil\'.\u001b[0m\n\u001b[0;35m          at: f (res://player.gd:5)\u001b[0m\n';
  const [entry] = parseLog(coloured);
  assert.equal(entry.kind, 'script-error');
  assert.equal(entry.message, "Invalid call. Nonexistent function 'foo' in base 'Nil'.");
  assert.equal(entry.where.line, 5);
  assert.equal(stripAnsi('\u001b[1;31mERROR:\u001b[0m x'), 'ERROR: x');
});

test('a warning is a warning, and a user error from push_error is an error', () => {
  const entries = parseLog('WARNING: 7 RIDs of type "CanvasItem" were leaked.\nSCRIPT WARNING: The variable "x" is declared but never used.\nUSER ERROR: made by hand\n');
  assert.deepEqual(entries.map((e) => e.kind), ['warning', 'script-warning', 'error']);
  assert.equal(entries[2].message, 'made by hand');
});

test('a message with no prefix is a text entry, and the at: line under it still belongs to it', () => {
  const [entry] = parseLog("Invalid call. Nonexistent function 'instance' in base 'PackedScene'.\n          at: spawn (res://spawner.gd:23)\n");
  assert.equal(entry.kind, 'text');
  assert.equal(entry.message, "Invalid call. Nonexistent function 'instance' in base 'PackedScene'.");
  assert.deepEqual(entry.where, { file: 'res://spawner.gd', line: 23, function: 'spawn' });
});

test('a blank line ends an entry, and a line that is not a continuation starts a text entry', () => {
  const entries = parseLog('ERROR: first\n\n          at: nowhere (res://a.gd:1)\nsomething else\n');
  assert.deepEqual(entries.map((e) => [e.kind, e.message]), [['error', 'first'], ['text', 'at: nowhere (res://a.gd:1)'], ['text', 'something else']]);
});

test('the editor\'s debugger line carries the file, the line and the function in front of the message', () => {
  const text = [
    'E 0:00:01:0123   player.gd:23 @ _process(): Invalid call. Nonexistent function \'foo\' in base \'Nil\'.',
    '  <GDScript Error>Invalid call. Nonexistent function \'foo\' in base \'Nil\'.',
    '  <GDScript Source>player.gd:23 @ _process()',
    '  <Stack Trace>player.gd:23 @ _process()',
    'W 0:00:02:0004   Unused variable',
  ].join('\n');
  const [error, warning] = parseLog(text);
  assert.equal(error.kind, 'error');
  assert.equal(error.message, "Invalid call. Nonexistent function 'foo' in base 'Nil'.");
  assert.deepEqual(error.where, { file: 'player.gd', line: 23, function: '_process' });
  assert.equal(warning.kind, 'warning');
  assert.equal(warning.message, 'Unused variable');
  assert.equal(warning.where, null);
});

test('the output panel names the file and the line before a parse error', () => {
  const [entry] = parseLog('res://scripts/player.gd:12 - Parse Error: Unexpected identifier "print" in class body.\n');
  assert.equal(entry.kind, 'script-error');
  assert.equal(entry.message, 'Unexpected identifier "print" in class body.');
  assert.deepEqual(entry.where, { file: 'res://scripts/player.gd', line: 12, function: null });
});

test('Windows line endings and a text with nothing in it', () => {
  const [entry] = parseLog('SCRIPT ERROR: a\r\n          at: f (res://a.gd:3)\r\n');
  assert.equal(entry.message, 'a');
  assert.equal(entry.where.line, 3);
  assert.deepEqual(parseLog(''), []);
  assert.deepEqual(parseLog(null), []);
  assert.deepEqual(parseLog('\n\n  \n'), []);
});
