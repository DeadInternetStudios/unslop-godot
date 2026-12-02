// The recipe in references/domains/input.md for adding an input action by hand. The key codes in it
// are the ones in the class reference, and a project written the way it says has the action as far
// as the scanner can tell. That the engine reads the same lines is tools/probes/input-action-entry.gd
// (docs/phase0.md, 3i), which runs on an engine and is not part of this file.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { SKILL, lib, runCli } from './helpers.mjs';

const note = readFileSync(join(SKILL, 'references', 'domains', 'input.md'), 'utf8');
const section = note.slice(note.indexOf('## Adding an action by hand'), note.indexOf('## Look-alikes'));
const snippet = /```ini\n([\s\S]*?)```/.exec(section)?.[1] ?? '';

// What the note calls each key, and the constant of the class reference it stands for.
const NAMES = {
  Space: 'KEY_SPACE', Left: 'KEY_LEFT', Right: 'KEY_RIGHT', Up: 'KEY_UP', Down: 'KEY_DOWN',
  Enter: 'KEY_ENTER', Escape: 'KEY_ESCAPE', Tab: 'KEY_TAB', Shift: 'KEY_SHIFT', Ctrl: 'KEY_CTRL',
};

const scratch = [];
after(() => { for (const dir of scratch) rmSync(dir, { recursive: true, force: true }); });

/** A project whose only script presses `jump`, with `input` added to project.godot as the note says. */
function project(input) {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-godot-recipe-'));
  scratch.push(dir);
  writeFileSync(join(dir, 'project.godot'), `config_version=5\n\n[application]\n\nconfig/name="Recipe"\nconfig/features=PackedStringArray("4.2")\n${input ? `\n${input}` : ''}`);
  writeFileSync(join(dir, 'player.gd'), 'extends CharacterBody2D\n\nfunc _physics_process(_delta: float) -> void:\n\tif Input.is_action_just_pressed("jump"):\n\t\tvelocity.y = -300.0\n');
  return dir;
}

const r002 = async (dir) => (JSON.parse((await runCli(['scan', dir, '--json'])).out).findings ?? []).filter((f) => f.rule === 'R002');

/** The number a constant has in the class reference, through the same command an agent would run. */
async function codeOf(constant) {
  const { out } = await runCli(['lookup', constant, '--json']);
  const found = /^const \w+ = (\d+)\b/.exec(JSON.parse(out).signature ?? '');
  assert.ok(found, `${constant} has a value in the class reference`);
  return Number(found[1]);
}

test('the note has one snippet, with one [input] section', () => {
  assert.ok(section.length > 200, 'the section is there');
  assert.equal(snippet.split('\n').filter((l) => l.trim() === '[input]').length, 1);
  assert.match(snippet, /^jump=\{$/m);
});

test('every key code in the table of the note is the number the class reference gives', async () => {
  const rows = [...section.matchAll(/^\| ([^|]+?) \| (\d[^|]*?) \|$/gm)];
  assert.ok(rows.length >= 4, 'the table is there');
  const seen = [];
  for (const [, keys, codes] of rows) {
    const names = keys.split(', ');
    const numbers = codes.split(', ');
    assert.equal(names.length, numbers.length, `${keys} has one code each`);
    for (const [i, name] of names.entries()) {
      assert.ok(NAMES[name], `${name} is a key this test knows`);
      assert.equal(Number(numbers[i]), await codeOf(NAMES[name]), `${name}`);
      seen.push(name);
    }
  }
  assert.deepEqual([...new Set(seen)].sort(), Object.keys(NAMES).sort(), 'the note lists the keys of the test and no others');
});

test('the letters the note lists are the codes of their capitals', async () => {
  const sentence = /A letter is the code of its capital: ([^.]+)\./.exec(section)?.[1] ?? '';
  const pairs = [...sentence.matchAll(/\b([A-Z]) (\d+)\b/g)];
  assert.ok(pairs.length >= 4, 'the letters are listed');
  for (const [, letter, code] of pairs) assert.equal(Number(code), await codeOf(`KEY_${letter}`), letter);
});

test('the Space code in the snippet is the one in the table, and the scanner sees the action', async () => {
  const space = Number(/"physical_keycode":(\d+)/.exec(snippet)[1]);
  assert.equal(space, await codeOf('KEY_SPACE'));

  const without = await r002(project(''));
  assert.equal(without.length, 1, 'with no action, R002 reports `jump`');
  assert.match(without[0].message, /`jump`/);

  assert.deepEqual(await r002(project(snippet)), [], 'with the snippet, R002 has nothing to report');
});

test('the line for a second key gives the action a second key event', async () => {
  const { readProject } = await lib('project/godot-config.mjs');
  const extra = /`(, Object\(InputEventKey,[^`]+\))`/.exec(section)?.[1];
  assert.ok(extra, 'the note shows the line for a second key');
  assert.match(extra, /"physical_keycode":\d+\)$/);
  const two = snippet.replace('\n]\n', `\n${extra}\n]\n`);
  assert.notEqual(two, snippet, 'the line went in before the closing bracket');

  const events = (text) => readProject(text).inputActions.get('jump').events;
  assert.deepEqual(events(snippet), ['InputEventKey']);
  assert.deepEqual(events(two), ['InputEventKey', 'InputEventKey']);
  assert.deepEqual(await r002(project(two)), []);
});
