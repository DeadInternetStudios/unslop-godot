// The catalog and the examples `explain` prints are generated from the rules and their
// fixtures. They are committed, so they must be the files a fresh build would write.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ROOT, lib, runCli } from './helpers.mjs';

const { render, CATALOG_PATH, EXAMPLES_PATH } = await import(`${ROOT}/tools/build-catalog.mjs`);
const { buildSheet, SHEET_PATH } = await import(`${ROOT}/tools/build-versions.mjs`);
const { allRules } = await lib('rules/registry.mjs');
await lib('rules/index.mjs');

test('the committed catalog and examples are what a fresh build writes', () => {
  const fresh = render();
  assert.equal(readFileSync(CATALOG_PATH, 'utf8'), fresh.catalog, 'run: node tools/build-catalog.mjs');
  assert.equal(readFileSync(EXAMPLES_PATH, 'utf8'), fresh.examples, 'run: node tools/build-catalog.mjs');
});

test('the committed version cheat sheet is what a fresh build writes', () => {
  assert.equal(readFileSync(SHEET_PATH, 'utf8'), buildSheet(), 'run: node tools/build-versions.mjs');
});

test('every rule has an example that its own fixtures produce', () => {
  const { rules } = JSON.parse(readFileSync(EXAMPLES_PATH, 'utf8'));
  for (const rule of allRules()) {
    const ex = rules[rule.id];
    assert.ok(ex, `${rule.id} has no example`);
    assert.ok(ex.code.length > 0, `${rule.id}: empty example`);
    assert.ok(ex.message, `${rule.id}: the example has no message`);
  }
});

test('explain tells what the rule is, why, and shows an example with its fix', async () => {
  const res = await runCli(['explain', 'T001']);
  assert.equal(res.code, 0);
  assert.match(res.out, /^T001  `:=` on a value that has no type/);
  assert.match(res.out, /Why it breaks:/);
  assert.match(res.out, /Example:/);
  assert.match(res.out, /The automatic fix:\n\s+- .*:=.*\n\s+\+ .*=/);
  assert.ok(res.out.split('\n').every((l) => l.length <= 110), 'lines stay readable');
});

test('explain says when the fix of its example is a lighter tier than its rule, and no example shows a fixture directive', async () => {
  const a003 = (await runCli(['explain', 'A003'])).out;
  assert.match(a003, /^error, confidence high, fix: review: /m, 'the rule is review: some of its fixes change what the code does');
  assert.match(a003, /\nThe automatic fix for this case \(other cases of the rule are review-tier\):\n\s+- .*\n\s+\+ .*/, 'the case shown is a safe one, and the page says so instead of seeming to disagree with itself');
  assert.doesNotMatch(a003, /\nThe automatic fix:\n/);
  assert.match((await runCli(['explain', 'T001'])).out, /\nThe automatic fix:\n/, 'a rule that is automatic and an example that is automatic need no note');
  const y001 = (await runCli(['explain', 'Y001'])).out;
  assert.match(y001, /\nThe review-tier fix for this case \(other cases of the rule are manual-tier\):\n/, 'the note goes both ways');
  const catalog = readFileSync(CATALOG_PATH, 'utf8');
  assert.ok(catalog.includes('The automatic fix for this case (other cases of the rule are review-tier):'), 'the catalog says it too');
  for (const id of ['V001', 'V002']) assert.doesNotMatch((await runCli(['explain', id])).out, /#! godot/, `${id}: the first line of a test file is not part of the example`);
  const { rules } = JSON.parse(readFileSync(EXAMPLES_PATH, 'utf8'));
  for (const [id, ex] of Object.entries(rules)) assert.ok(!ex.code.some((line) => /^#!\s*godot\b/.test(line)), `${id}: the example is code, not the target line of a fixture`);
  assert.doesNotMatch(catalog, /^#! godot/m);
});

test('explain shows the measurements a scan leaves out, and a scan prints the short why only', async () => {
  const long = await runCli(['explain', 'T001']);
  assert.match(long.out, /\nDetails: A Variant is what you get/);
  const json = JSON.parse((await runCli(['explain', 'T001', '--json'])).out);
  assert.ok(json.why.length <= 480 && !json.why.includes('A Variant is what you get'));
  assert.match(json.detail, /^A Variant is what you get/);
  const plain = JSON.parse((await runCli(['explain', 'D001', '--json'])).out);
  assert.equal(plain.detail, null);
  assert.doesNotMatch((await runCli(['explain', 'D001'])).out, /Details:/);
});

test('explain takes lower case ids, wildcards and several ids', async () => {
  assert.match((await runCli(['explain', 't001'])).out, /^T001/);
  const many = await runCli(['explain', 'D00?']);
  assert.ok(['D001', 'D002', 'D003', 'D004', 'D005', 'D006'].every((id) => many.out.includes(`${id}  `)));
  const two = JSON.parse((await runCli(['explain', 'T001', 'A004', '--json'])).out);
  assert.deepEqual(two.map((r) => r.id), ['T001', 'A004']);
});

test('explain suggests the rule that was meant, and exits 2', async () => {
  const res = await runCli(['explain', 'T0O1']);
  assert.equal(res.code, 2);
  assert.match(res.err, /no rule called T0O1\. Did you mean T001/);
  assert.equal((await runCli(['explain'])).code, 2);
});
