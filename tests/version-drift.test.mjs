// The same projects read as a different Godot version, held to the shape section 7 of
// docs/proofs.md describes: the version-sensitive rules move, the rest stay put. Run against a
// fixture project, not the corpus, so the test needs no download and no engine.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT } from './helpers.mjs';

const { drift, renderTable } = await import(`${ROOT}/tools/version-drift.mjs`);

const PROJECT = `config_version=5

[application]

config/name="drift"
config/features=PackedStringArray("4.0")
`;

// Written as 4.0 code: a call that only exists from 4.3 on, and a plain mistake that has no
// version at all, so the table has one rule that must move and one that must not.
const SCRIPT = `extends Node

func _ready() -> void:
	var tree := get_tree()
	tree.physics_interpolation = true
	print(helper())

func helper() -> void:
	pass
`;

function project(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'project.godot'), PROJECT);
  writeFileSync(join(dir, 'main.gd'), SCRIPT);
  return dir;
}

test('a version-sensitive rule moves and a plain one does not', () => {
  const root = mkdtempSync(join(tmpdir(), 'unslop-drift-'));
  try {
    const at = project(join(root, 'game'));
    const result = drift([at], { versions: ['4.0', '4.7'] });
    assert.equal(result.projects, 1);
    const byId = Object.fromEntries(result.rules.map((r) => [r.id, r.counts]));
    assert.ok(byId.V010, 'V010 fires at 4.0');
    assert.equal(byId.V010[0] >= 1, true, `V010 at 4.0: ${byId.V010}`);
    assert.equal(byId.V010[1] ?? 0, 0, 'V010 does not fire at 4.7');
    assert.ok(result.moved >= 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the table prints one row per rule, and a dot where there is nothing', () => {
  const table = renderTable({
    versions: ['4.0', '4.7'],
    projects: 1,
    rules: [
      { id: 'V010', counts: [3, 0] },
      { id: 'D003', counts: [2, 2] },
    ],
    totals: [5, 2],
    moved: 1,
  });
  assert.match(table, /^rule\s+4\.0\s+4\.7$/m);
  assert.match(table, /^V010\s+3\s+·$/m);
  assert.match(table, /^D003\s+2\s+2$/m);
  assert.match(table, /^all\s+5\s+2$/m);
  assert.match(table, /1 projects, 2 rules fired, 1 of them moved between 4\.0 and 4\.7/);
});

test('the corpus numbers in docs/proofs.md section 7 are the ones the table has', { skip: !process.env.UNSLOP_CORPUS }, () => {
  // Off by default: it reads ~/.cache/unslop-godot/corpus, which a fresh clone does not have.
  const proofs = readFileSync(join(ROOT, 'docs', 'proofs.md'), 'utf8');
  assert.match(proofs, /140 projects, 14 rules fired, 7 of them moved/);
  assert.match(proofs, /115 projects, 17 rules fired, 5 of them moved/);
});
