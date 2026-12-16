// Section 8 of docs/proofs.md is the output of tools/engine-coverage.mjs on the demo. The tool
// starts an engine, so the join itself is tested without one: a hand-made check result and a
// hand-made scan are joined the way the engine module joins them, and the table in the doc is
// compared to what the tool prints. The run that needs a binary is skipped unless UNSLOP_ENGINE_TESTS.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';

const { compare, projectsUnder, MISSING_ASSET } = await import(pathToFileURL(join(ROOT, 'tools', 'engine-coverage.mjs')).href);
const proofs = readFileSync(join(ROOT, 'docs', 'proofs.md'), 'utf8');
const section = proofs.slice(proofs.indexOf('## 8. The engine and the scan'));

test('a scan error the engine loaded clean is counted, and one on a file it never loaded is not', () => {
  const scan = { findings: [
    { file: 'scripts/a.gd', line: 3, id: 'A001', severity: 'error' },
    { file: 'project.godot', line: 15, id: 'P003', severity: 'error' },
    { file: 'scripts/b.gd', line: 9, id: 'T001', severity: 'error' },
    { file: 'scripts/b.gd', line: 9, id: 'V010', severity: 'advisory' },
  ] };
  const check = {
    requested: ['scripts/a.gd', 'scripts/b.gd'],
    findings: [
      { source: 'engine', file: 'scripts/a.gd', line: 3, message: 'Function "QueueFree()" not found', explainedBy: ['A001'] },
      { source: 'engine', file: 'scripts/b.gd', line: 4, message: 'The member "thing" was not found in base self', explainedBy: [] },
      { source: 'engine', file: 'scenes/main.tscn', line: null, message: 'Failed loading resource: res://x.png', explainedBy: [] },
    ],
  };
  const c = compare(scan, check);
  assert.equal(c.engine, 2, 'the missing-asset message is not about the code');
  assert.equal(c.agreed, 1);
  assert.equal(c.engineOnly.length, 1);
  assert.deepEqual(c.scanOnly.map((f) => f.id), ['T001'], 'project.godot is not a file the engine loaded, and V010 is only an advisory');
  assert.equal(c.assetNoise, 1);
});

test('every message about a missing asset is recognised as one', () => {
  for (const message of [
    'Resource file not found:  (expected type: )',
    'Failed loading resource: res://bullet.png. Make sure resources have been imported',
    'res://Mob.tscn:13 - Parse Error: [ext_resource] referenced non-existent resource at: res://mob.png',
    "res://face_happy.png:4 - ext_resource, invalid UID: uid://d3u7 - using text path instead",
    "Class 'Font' or its base class cannot be instantiated.",
  ]) assert.match(message, MISSING_ASSET, message);
  assert.doesNotMatch('Function "QueueFree()" not found in base self.', MISSING_ASSET);
});

test('the table in the proof is the shape the tool prints', () => {
  assert.match(section, /node tools\/engine-coverage\.mjs examples\/slop-arena --assets/);
  for (const row of ['| as shipped | 37 | 15 | 15 | 0 | 28 |', '| after `fix --tier review` | 13 | 8 | 8 | 0 | 8 |', '| after the 14 manual edits | 0 | 0 | — | 0 | 0 |']) {
    assert.ok(section.includes(row), row);
  }
});

test('projectsUnder finds a project at or below a folder, and not inside addons', () => {
  const found = [...projectsUnder(join(ROOT, 'examples'))];
  assert.ok(found.some((p) => p.endsWith('slop-arena')), found.join(', '));
  assert.ok(!found.some((p) => p.includes('/addons/')));
});
