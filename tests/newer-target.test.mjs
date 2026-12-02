// A project can name a Godot newer than the newest class reference in the facts. A name the facts
// lack may be something that version added, so "not in the API" becomes advice there.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { lib, runCli } from './helpers.mjs';

const { Facts } = await lib('facts.mjs');
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

function project(version, script) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-newer-'));
  dirs.push(root);
  writeFileSync(join(root, 'project.godot'), `config_version=5\n\n[application]\nconfig/features=PackedStringArray("${version}")\n`);
  writeFileSync(join(root, 'main.gd'), script);
  return root;
}

const SCRIPT = `extends Node

@export_brand_new var speed := 3.0

func _ready() -> void:
\tvar node := Node.new()
\tnode.set_visibility_of_everything(true)
\tOS.window_fullscreen = true
`;

const scan = async (root) => {
  const result = await runCli(['scan', root, '--json']);
  return JSON.parse(result.out).findings.map((f) => ({ rule: f.rule, severity: f.severity, confidence: f.confidence, message: f.message }));
};

test('a target newer than the facts says so, and an older or covered one does not', () => {
  const newest = Facts.load().versions.at(-1).id;
  const newer = Facts.load({ target: '4.9' }).target;
  assert.equal(newer.known, false);
  assert.equal(newer.beyond, true);
  assert.equal(newer.nearest, newest);
  assert.notEqual(Facts.load({ target: '4.2' }).target.beyond, true);
  assert.notEqual(Facts.load({ target: newest }).target.beyond, true);
  assert.equal(Facts.load({ target: '3.5' }).target.beyond, false, 'older than the facts is not newer');
});

test('"not in the API" is advice for a project that targets a newer Godot', async () => {
  const found = await scan(project('4.9', SCRIPT));
  const missing = found.filter((f) => f.rule === 'A001' || f.rule === 'A007');
  assert.deepEqual(missing.map((f) => f.rule).sort(), ['A001', 'A007']);
  for (const f of missing) {
    assert.equal(f.severity, 'advisory', `${f.rule} is advice`);
    assert.equal(f.confidence, 'judgment');
    assert.match(f.message, /Godot 4\.9 is newer than the facts, which end at \d+\.\d+(\.\d+)?, so it may have added this/);
  }
  assert.equal(found.find((f) => f.rule === 'V013').severity, 'error', 'a Godot 3 name is not new in any later version');
});

test('the same names are errors when the facts cover the target', async () => {
  const found = await scan(project('4.3', SCRIPT));
  for (const rule of ['A001', 'A007']) {
    const f = found.find((x) => x.rule === rule);
    assert.equal(f.severity, 'error', rule);
    assert.ok(!/newer than the facts/.test(f.message), rule);
  }
});

test('the header says what the facts cover, and nothing about a covered target', async () => {
  const newer = await runCli(['scan', project('4.9', SCRIPT), '--no-color']);
  assert.match(newer.out, /^Checking against Godot 4\.9 \(from project\.godot; the facts end at \d+\.\d+(\.\d+)?, so a name missing from them is advice, not an error\)\./);
  const covered = await runCli(['scan', project('4.3', SCRIPT), '--no-color']);
  assert.match(covered.out, /^Checking against Godot 4\.3 \(from project\.godot\)\./);
});

test('a class name the facts lack is judged by what the facts can speak for', async () => {
  const root = project('4.9', 'extends Node\n\nfunc _ready() -> void:\n\tvar thing: BrandNewServer = null\n\tprint(thing)\n');
  const found = (await scan(root)).find((f) => f.rule === 'A001');
  assert.equal(found.severity, 'advisory');
  assert.match(found.message, /is not a class in Godot \d+\.\d+(\.\d+)? or in this project's scripts/);
  assert.ok(!/Godot 4\.9 or in this project/.test(found.message), 'it does not claim 4.9 has no such class');
});
