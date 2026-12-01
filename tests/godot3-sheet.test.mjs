// The Godot 3 pages tell a reader what an old form became. They are only useful if the scanner
// finds every old form they list, and if every Godot 4 name they offer exists.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { projectGodot, scanFiles } from './harness.mjs';
import { ROOT, lib } from './helpers.mjs';

const { SYNTAX, CALLS } = await import(`${ROOT}/tools/data/godot3-syntax.mjs`);
const { buildSheets, SHEET_PATH, RENAMES_PATH } = await import(`${ROOT}/tools/build-godot3-sheet.mjs`);
const { unknownGodot4Names } = await import(`${ROOT}/tools/lib/godot4-names.mjs`);
const { Facts } = await lib('facts.mjs');
const { ADVICE_ROWS } = await lib('rules/godot3-advice.mjs');

const facts = Facts.load();
const main = readFileSync(SHEET_PATH, 'utf8');
const renames = readFileSync(RENAMES_PATH, 'utf8');

test('the scanner reports every old form the sheet lists', () => {
  const rows = [...SYNTAX, ...CALLS];
  const files = { 'project.godot': projectGodot('4.3') };
  rows.forEach((r, i) => { files[`row${i}.gd`] = r.code; });
  const { findings, internalErrors } = scanFiles(files);
  assert.deepEqual(internalErrors, []);
  const missed = rows.filter((r, i) => !findings.some((f) => f.file === `row${i}.gd` && f.id.startsWith('V'))).map((r) => r.old);
  assert.deepEqual(missed, [], 'the sheet lists an old form that no V rule reports');
});

test('every syntax and call row has an old form, a new form and a script', () => {
  for (const r of [...SYNTAX, ...CALLS]) assert.ok(r.old && r.new && r.code, `incomplete row: ${JSON.stringify(r)}`);
});

test('every piece of advice the scanner gives for a removed name is on the sheet', () => {
  const missing = ADVICE_ROWS.filter(({ text }) => !main.includes(text)).map(({ key }) => key);
  assert.deepEqual(missing, []);
});

test('the renames page has the engine rows, with the class they belong to', () => {
  assert.match(renames, /\| `add_color_override\(\)` \| `add_theme_color_override\(\)` \| `Control` \|/);
  assert.match(renames, /\| `KinematicBody2D` \| `CharacterBody2D` \|/);
  assert.match(renames, /\| `text_entered` \| `text_submitted` \| `LineEdit` \|/);
  assert.match(renames, /\| `BUTTON_LEFT` \| `MOUSE_BUTTON_LEFT` \|/);
});

test('one page is short enough to read whole and the other says to search it', () => {
  assert.ok(main.length < 16000, `godot3-to-4.md is ${main.length} bytes: move the long tables to godot3-renames.md`);
  assert.match(renames, /search it for the Godot 3 name/);
  assert.match(main, /godot3-renames\.md/);
});

test('every table row has two or three cells, so a table cannot break', () => {
  for (const text of [main, renames]) {
    for (const line of text.split('\n').filter((l) => l.startsWith('|'))) {
      const cells = line.split('|').length - 2;
      assert.ok(cells === 2 || cells === 3, `a row with ${cells} cells: ${line.slice(0, 80)}`);
    }
  }
});

test('the name validator rejects a Godot 4 name that does not exist and accepts the real ones', () => {
  assert.deepEqual(unknownGodot4Names(facts, 'Use `FileAccess.open(path, FileAccess.READ)` and `@export_range(0, 10)`.', 'x'), []);
  assert.deepEqual(unknownGodot4Names(facts, 'Declare `@rpc("any_peer", "call_local") func f()`.', 'x'), []);
  assert.match(unknownGodot4Names(facts, 'Use `FileAccess.opened(path)`.', 'x').join('\n'), /FileAccess has no opened/);
  assert.match(unknownGodot4Names(facts, 'Write `@export_ranged(0, 10)`.', 'x').join('\n'), /no such annotation/);
  assert.match(unknownGodot4Names(facts, 'Call `Filez.open()`.', 'x').join('\n'), /no class Filez/);
});

test('the pages are what a fresh build writes', () => {
  const fresh = buildSheets();
  assert.equal(fresh[SHEET_PATH], main, 'run: node tools/build-godot3-sheet.mjs');
  assert.equal(fresh[RENAMES_PATH], renames, 'run: node tools/build-godot3-sheet.mjs');
});
