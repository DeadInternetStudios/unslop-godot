// The cost table in docs/proofs.md section 3 is the real output of the three scan forms on the
// demo. The numbers were written by hand from a scan in a different format once already; this
// test runs the command and compares, so the table cannot drift from what the tool prints.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOT, runCli } from './helpers.mjs';

const DEMO = `${ROOT}/examples/slop-arena`;

// The demo has errors, so `scan` exits 1 on purpose. runCli hands back the output either way.
const run = async (...args) => {
  const { out, code } = await runCli(['scan', DEMO, ...args]);
  assert.equal(code, 1, 'the demo scan exits 1: it has errors');
  return out;
};

const bytes = (text) => Buffer.byteLength(text, 'utf8');
const near = (actual, expected, slack) => Math.abs(actual - expected) <= slack;

test('the three forms of a demo scan cost what the table says', async () => {
  const plain = bytes(await run());
  const short = bytes(await run('--short'));
  const json = bytes(await run('--json'));
  assert.ok(near(plain, 38_583, 2_500), `default: ${plain}`);
  assert.ok(near(short, 10_643, 1_000), `--short: ${short}`);
  assert.ok(near(json, 87_854, 5_000), `--json: ${json}`);
  assert.ok(short < plain && plain < json, `short ${short} < default ${plain} < json ${json}`);
});

test('the default form carries the evidence, the fix and the why; the short one does not', async () => {
  const plain = await run();
  const short = await run('--short');
  assert.match(plain, /^ +fix \[(manual|review|auto)\] /m, 'a fix line is indented under the finding');
  assert.match(plain, /^ +why: /m, 'a why line is indented under the finding');
  assert.doesNotMatch(short, /why: /, '--short leaves the why out');
  const lines = short.split('\n').filter((l) => /: (error|warning|advisory) [A-Z]\d{3} /.test(l));
  assert.ok(lines.length >= 64, `${lines.length} one-line findings`);
  for (const line of lines) assert.match(line, /^\S+:\d+:\d+: (error|warning|advisory) [A-Z]\d{3} /, line.slice(0, 120));
});

test('the JSON carries the patch edits the text forms leave out', async () => {
  const report = JSON.parse(await run('--json'));
  assert.equal(report.findings.length, 64);
  assert.equal(report.counts.error + report.counts.warning + report.counts.advisory, 64);
  const withEdits = report.findings.filter((f) => f.fix?.edits?.length);
  assert.ok(withEdits.length >= 30, `${withEdits.length} findings carry edits`);
  for (const f of withEdits.slice(0, 5)) {
    assert.ok(Number.isInteger(f.fix.edits[0].start) && typeof f.fix.edits[0].text === 'string', f.rule);
  }
});
