// examples/store-review is the second example: the mistakes a store's build review sends back,
// in the shapes they reach a real project. It has to do what its own README says: `scan` finds
// the planted mistakes and nothing else, `fix --tier review` repairs the one that has a patch,
// the listed hand edits close every error, and the two debug-build branches are left alone.
// Every test works on a copy, so the example itself is never written to.

import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { ROOT, runCli } from './helpers.mjs';

const HERE = join(ROOT, 'examples', 'store-review');
const expected = JSON.parse(readFileSync(join(HERE, 'expected.json'), 'utf8'));
const readme = readFileSync(join(HERE, 'README.md'), 'utf8');
const { applyManualEdits } = await import(pathToFileURL(join(HERE, 'manual-steps.mjs')).href);

const made = [];
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

/** A copy of the example in a new folder, without what unslop-godot keeps in .unslop. */
function copyExample() {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-store-review-'));
  made.push(dir);
  cpSync(HERE, dir, { recursive: true, filter: (src) => !/[\\/]\.(unslop|godot)$/.test(src) });
  return dir;
}

const json = async (argv) => {
  const res = await runCli(argv);
  return { code: res.code, doc: JSON.parse(res.out) };
};
const scan = async (dir) => (await json(['scan', dir, '--json', '--all'])).doc.findings;
const withLine = (items) => items.map((f) => `${f.rule} ${f.path ?? f.file}:${f.line}`).sort();

const planted = expected.planted;

test('the scan finds every planted mistake, on the line the list gives, and nothing else', async () => {
  const found = await scan(copyExample());
  assert.deepEqual(withLine(found), withLine(planted));
  const tiers = new Map(found.map((f) => [`${f.rule} ${f.path}:${f.line}`, f.fix.tier]));
  for (const p of planted) assert.equal(tiers.get(`${p.rule} ${p.file}:${p.line}`), p.tier, `${p.rule} in ${p.file}:${p.line} has the fix tier ${p.tier}`);
});

test('the list says what was done wrong, and only what is left carries a reason', () => {
  assert.ok(planted.length >= 10);
  assert.ok(new Set(planted.map((p) => p.rule[0])).size >= 4);
  for (const p of planted) {
    assert.ok(p.what && p.what.length > 20, `${p.rule} in ${p.file} says what is wrong`);
    assert.ok(['fix', 'manual', 'left'].includes(p.then), `${p.rule} in ${p.file}: ${p.then}`);
    assert.equal(Boolean(p.why), p.then === 'left', `${p.rule} in ${p.file}: only what is left has a reason`);
  }
  const fixed = planted.filter((p) => p.then === 'fix').length;
  assert.equal(expected.fix.applied, fixed + expected.cascade.length);
  assert.equal(expected.fix.remaining, planted.length - expected.fix.applied);
});

test('the README gives the counts the list has', () => {
  const rules = new Set(planted.map((p) => p.rule)).size;
  const families = new Set(planted.map((p) => p.rule[0])).size;
  assert.match(readme, new RegExp(`\\b${planted.length} mistakes\\b`));
  assert.match(readme, new RegExp(`\\b${rules} rules\\b`));
  assert.match(readme, new RegExp(`\\b${families} families\\b`));
  assert.match(readme, new RegExp(`\\b${expected.afterManual.left} findings\\b`));
});

test('fix and the nine hand edits leave the two debug branches, and a second run changes nothing', async () => {
  const dir = copyExample();
  const fixed = await json(['fix', dir, '--tier', 'review', '--backup', '--json']);
  assert.equal(fixed.doc.applied.length, expected.fix.applied);
  assert.equal(fixed.doc.files.length, expected.fix.files);
  assert.equal(fixed.doc.passes, expected.fix.passes);
  const afterFix = await scan(dir);
  assert.equal(afterFix.length, expected.fix.remaining);
  const again = await json(['fix', dir, '--tier', 'review', '--json']);
  assert.equal(again.doc.applied.length, 0, 'a second run has nothing left to apply');

  assert.equal(applyManualEdits(dir), expected.manual.length);
  const found = await scan(dir);
  assert.equal(found.length, expected.afterManual.left);
  assert.equal(found.filter((f) => f.severity === 'error').length, expected.afterManual.errors);
  assert.deepEqual(found.map((f) => f.rule).sort(), ['X015', 'X015']);
});

test('the count in docs/proofs.md is the count here', () => {
  const proofs = readFileSync(join(ROOT, 'docs', 'proofs.md'), 'utf8');
  const fixed = planted.filter((p) => p.then === 'fix').length;
  const manual = planted.filter((p) => p.then !== 'fix').length;
  const row = `| **total** | **${planted.length}** | **${planted.length}** | **${fixed}** | **${manual}** |`;
  assert.ok(proofs.includes(row), `docs/proofs.md carries the row:\n${row}`);
});

test('the plant is a store-review defect, not a store-page one', () => {
  const rules = new Set(planted.map((p) => p.rule));
  for (const rule of ['X011', 'X012', 'X013', 'X014', 'X015', 'W006']) assert.ok(rules.has(rule), `the example plants ${rule}`);
  assert.ok(!rules.has('K009'), 'nothing about JSON here');
  assert.equal(expected.engine.godot, '4.2.2');
  assert.equal(expected.engine.errorsAfter, 0);
});
