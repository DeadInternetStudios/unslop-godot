// examples/slop-arena is the demo the README points at. It has to do what its own README says:
// `scan` finds the mistakes that were planted and nothing else, `fix` repairs the ones expected.json
// says it repairs, the listed hand edits close the errors that are left, and a second run changes
// nothing. Every test works on a copy, so the demo itself is never written to.
//
// Against a real engine: UNSLOP_ENGINE_TESTS=1 node --test tests/demo.test.mjs
// (or UNSLOP_ENGINE_TESTS=/path/to/Godot to name the binary).

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { ROOT, lib, runCli, withState } from './helpers.mjs';

const DEMO = join(ROOT, 'examples', 'slop-arena');
const expected = JSON.parse(readFileSync(join(DEMO, 'expected.json'), 'utf8'));
const readme = readFileSync(join(DEMO, 'README.md'), 'utf8');
const { applyManualEdits, manualEdits } = await import(pathToFileURL(join(DEMO, 'manual-steps.mjs')).href);
const { invocation } = await lib('cli/context.mjs');

const posix = process.platform !== 'win32';
const made = [];
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

/** A copy of the demo in a new folder. What unslop-godot keeps in .unslop is left behind. */
function copyDemo() {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-demo-'));
  made.push(dir);
  cpSync(DEMO, dir, { recursive: true, filter: (src) => !/[\\/]\.(unslop|godot)$/.test(src) });
  return dir;
}

/** The hash of every file below `dir`, by path. */
function snapshot(dir) {
  const out = new Map();
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name === '.unslop') continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else out.set(relative(dir, path).split(sep).join('/'), createHash('sha1').update(readFileSync(path)).digest('hex'));
    }
  };
  walk(dir);
  return out;
}

const json = async (argv) => {
  const res = await runCli(argv);
  return { code: res.code, doc: JSON.parse(res.out), err: res.err };
};
const scan = async (dir) => (await json(['scan', dir, '--json', '--all'])).doc.findings;
const fix = (dir) => json(['fix', dir, '--tier', 'review', '--backup', '--json']);

const planted = expected.planted;
const byRule = (items) => items.map((f) => `${f.rule} ${f.path ?? f.file}`).sort();
const withLine = (items) => items.map((f) => `${f.rule} ${f.path ?? f.file}:${f.line}`).sort();

test('the scan finds every planted mistake, on the line the list gives, and nothing else', async () => {
  const found = await scan(copyDemo());
  assert.deepEqual(withLine(found), withLine(planted));
  const tiers = new Map();
  for (const f of found) tiers.set(`${f.rule} ${f.path}:${f.line}`, [...(tiers.get(`${f.rule} ${f.path}:${f.line}`) ?? []), f.fix.tier]);
  for (const p of planted) assert.ok(tiers.get(`${p.rule} ${p.file}:${p.line}`).includes(p.tier), `${p.rule} in ${p.file}:${p.line} has the fix tier ${p.tier}`);
});

test('the list says what was done wrong in each place, and why a judgment is left alone', () => {
  assert.ok(planted.length >= 25);
  assert.ok(new Set(planted.map((p) => p.rule[0])).size >= 12);
  for (const p of planted) {
    assert.ok(p.what && p.what.length > 20, `${p.rule} in ${p.file} says what is wrong`);
    assert.ok(['fix', 'manual', 'left'].includes(p.then), `${p.rule} in ${p.file}: ${p.then}`);
    assert.equal(Boolean(p.why), p.then === 'left', `${p.rule} in ${p.file}: only what is left has a reason`);
  }
  const fixed = planted.filter((p) => p.then === 'fix').length;
  assert.equal(fixed, planted.length - expected.fix.remaining);
  assert.equal(expected.fix.applied, fixed + expected.cascade.length);
});

test('the README gives the counts the list has', () => {
  const rules = new Set(planted.map((p) => p.rule)).size;
  const families = new Set(planted.map((p) => p.rule[0])).size;
  assert.match(readme, new RegExp(`\\b${planted.length} mistakes\\b`));
  assert.match(readme, new RegExp(`\\b${rules} rules\\b`));
  assert.match(readme, new RegExp(`\\b${families} families\\b`));
  assert.match(readme, new RegExp(`\\b${expected.fix.applied} findings\\b`));
  assert.match(readme, new RegExp(`\\b${expected.afterManual.left} findings\\b`));
});

test('the README quotes the head and the foot of the scan as the tool prints them', async () => {
  const dir = copyDemo();
  const here = process.cwd();
  process.chdir(ROOT);
  const typed = invocation(); // as the person types it in the README: from the root of this repository
  process.chdir(here);
  const res = await runCli(['scan', dir], { cwd: ROOT });
  const text = res.out.replaceAll(typed, 'node skills/unslop-godot/scripts/unslop.mjs').replaceAll(dir, 'examples/slop-arena');
  const head = text.slice(0, text.indexOf('\n\n', text.indexOf('To see the safe fixes')));
  assert.ok(head.includes(`${planted.length} findings (`), 'the head is the one with the totals');
  assert.ok(readme.includes(head), `the README's head is not what the scan prints:\n${head}`);
  const [summary, ...sentences] = text.slice(text.lastIndexOf('\nunslop-godot \u00b7 ') + 1).trimEnd().split('\n');
  const sum = summary.replace(/ \u00b7 \d+ ms$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(readme, new RegExp(`${sum} \\u00b7 \\d+ ms`), 'the README ends the scan with the line the tool prints');
  assert.ok(sentences.length >= 3);
  for (const sentence of sentences) assert.ok(readme.includes(sentence), `the README quotes: ${sentence}`);
});

test('a fix at the safe tier says how many fixes wait for --tier review and which command previews them; a fix at both tiers does not', async () => {
  const dir = copyDemo();
  const found = await scan(dir);
  const mechanical = (kind) => found.filter((f) => f.fix?.kind === kind).length;
  assert.ok(mechanical('auto') > 0 && mechanical('review') > 0, 'the demo has both kinds of fix');
  const safe = await runCli(['fix', dir, '--dry-run', '--no-color']);
  assert.equal(safe.out.split('\n')[0], `Safe fixes only (${mechanical('auto')}). At least ${mechanical('review')} more change what the code does, so they wait for --tier review. To preview them: ${invocation()} fix --dry-run --tier review ${dir}`);
  assert.doesNotMatch((await runCli(['fix', dir, '--dry-run', '--tier', 'review', '--no-color'])).out, /Safe fixes only|wait for --tier review/);
});

test('a note (an advisory) is listed with no patch, so no fix count and no hand edit in the list counts it as a repair', async () => {
  const found = await scan(copyDemo());
  const notes = found.filter((f) => f.severity === 'advisory');
  assert.ok(notes.length >= 2);
  for (const note of notes) assert.equal(note.fix.kind, 'manual', `${note.rule} in ${note.path} is a note, not a patch`);
  const advisories = planted.filter((p) => notes.some((n) => n.rule === p.rule && n.path === p.file && n.line === p.line));
  assert.equal(advisories.length, notes.length);
  for (const p of advisories) assert.equal(p.then, 'left', `${p.rule} in ${p.file}: the tool leaves a note alone`);
});

test('fix --tier review repairs what the list says and leaves the rest', async () => {
  const dir = copyDemo();
  const { code, doc } = await fix(dir);
  assert.equal(code, 0);
  assert.equal(doc.applied.length, expected.fix.applied);
  assert.equal(doc.files.length, expected.fix.files);
  assert.equal(doc.passes, expected.fix.passes);
  assert.equal(doc.remaining, expected.fix.remaining);
  assert.deepEqual(doc.reverted, []);
  assert.deepEqual(doc.skipped, []);
  assert.deepEqual(byRule(await scan(dir)), byRule(planted.filter((p) => p.then !== 'fix')));
});

test('the fix finds one thing nobody planted, after it has changed the spider, and removes it too', async () => {
  const { doc } = await fix(copyDemo());
  const [extra] = expected.cascade;
  const hit = doc.applied.find((a) => a.id === extra.rule && a.file === extra.file);
  assert.ok(hit, `${extra.rule} in ${extra.file} is among the fixes`);
  assert.equal(hit.pass, 2);
  assert.ok(!planted.some((p) => p.rule === extra.rule));
});

test('the hand edits close every error that is left', async () => {
  const dir = copyDemo();
  await fix(dir);
  assert.equal(applyManualEdits(dir), expected.manual.length);
  const found = await scan(dir);
  assert.deepEqual(found.filter((f) => f.severity === 'error'), []);
  assert.deepEqual(byRule(found), byRule(planted.filter((p) => p.then === 'left')));
  assert.equal(found.length, expected.afterManual.left);
});

test('every hand edit says which findings it closes, and each one is in the list', () => {
  for (const edit of manualEdits()) {
    assert.ok(edit.closes.length > 0);
    for (const rule of edit.closes) assert.ok(planted.some((p) => p.rule === rule && p.then === 'manual'), `${rule} is planted and left to a person`);
  }
  const closed = new Set(manualEdits().flatMap((e) => e.closes));
  for (const p of planted.filter((x) => x.then === 'manual')) assert.ok(closed.has(p.rule), `${p.rule} has an edit`);
});

test('the hand edits write nothing unless every one of them fits', async () => {
  const dir = copyDemo();
  await fix(dir);
  applyManualEdits(dir);
  const before = snapshot(dir);
  assert.throws(() => applyManualEdits(dir), /exactly once/);
  assert.deepEqual(snapshot(dir), before);
});

test('a second run of the fix changes nothing', async () => {
  const dir = copyDemo();
  await fix(dir);
  const before = snapshot(dir);
  const { doc } = await fix(dir);
  assert.equal(doc.applied.length, 0);
  assert.equal(doc.passes, 0);
  assert.deepEqual(snapshot(dir), before);
});

test('the table of the whole demo in the root README counts the three stages the way they run', async () => {
  const root = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const row = root.split('\n').find((l) => l.startsWith('| findings |'));
  assert.ok(row, 'the root README has the row of finding counts');
  const cells = row.split('|').map((c) => c.trim()).filter(Boolean);
  assert.equal(cells.length, 4, 'a label and one cell for each of the three stages');
  const before = stage(cells[1]);
  const afterFix = stage(cells[2]);
  const afterManual = stage(cells[3]);

  const dir = copyDemo();
  const first = await scan(dir);
  assert.equal(before.total, first.length);
  for (const level of ['error', 'warning', 'advisory']) {
    assert.equal(before[level], first.filter((f) => f.severity === level).length, `${level} count before`);
  }

  await fix(dir);
  const fixed = await scan(dir);
  assert.equal(afterFix.total, fixed.length);
  for (const level of ['error', 'warning', 'advisory']) {
    assert.equal(afterFix[level], fixed.filter((f) => f.severity === level).length, `${level} count after the fixes`);
  }

  applyManualEdits(dir);
  const edited = await scan(dir);
  assert.equal(afterManual.total, edited.length);
  assert.equal(afterManual.error, 0);
  for (const level of ['warning', 'advisory']) {
    assert.equal(afterManual[level], edited.filter((f) => f.severity === level).length, `${level} count after the hand edits`);
  }
  assert.equal(planted.filter((p) => p.then === 'left').length, edited.length, 'what the table calls left is what the list calls left');
});

/** The counts in a cell of the table, such as `29 (14 errors, 11 warnings, 4 advisories)`. */
function stage(text) {
  const total = Number(/^(\d+)/.exec(text)?.[1]);
  assert.ok(total > 0, `a count in ${text}`);
  const count = (word) => {
    const digits = new RegExp(`(\\d+) ${word}`).exec(text);
    return digits ? Number(digits[1]) : 0;
  };
  return { total, error: count('errors'), warning: count('warnings'), advisory: count('advisories') };
}

test('the report of the whole demo fits in 40 lines and names what was fixed, what needs a person and how it was checked', async () => {
  const dir = copyDemo();
  const { out, code } = await withState(async () => {
    await fix(dir);
    return runCli(['report', dir, '--keep', '--no-color']);
  });
  assert.equal(code, 0);
  const lines = out.trimEnd().split('\n');
  assert.ok(lines.length <= 40, `${lines.length} lines`);
  assert.match(lines[0], /^## unslop-godot report: Slop Arena/);
  for (const head of [/^\*\*Fixed \(\d+\)\*\*$/, /^\*\*Needs you \(\d+\)\*\*$/, /^\*\*Advisories \(\d+\)\*\*$/, /^\*\*How this was checked:\*\* statically-verified:/]) assert.ok(lines.some((l) => head.test(l)), String(head));
  assert.equal(Number(/Fixed \((\d+)\)/.exec(out)[1]), expected.fix.applied, 'the report counts the fixes the list expects');
});

test('the fix leaves the pictures, the sounds and the music alone', async () => {
  const dir = copyDemo();
  const before = snapshot(dir);
  await fix(dir);
  const after = snapshot(dir);
  const kept = [...before.keys()].filter((p) => p.startsWith('assets/'));
  assert.ok(kept.length >= 14);
  for (const path of kept) assert.equal(after.get(path), before.get(path), `${path} is the same`);
  const gone = [...before.keys()].filter((p) => !after.has(p));
  assert.deepEqual(gone, [], 'no file is removed');
});

// ---------------------------------------------------------------------------
// with a real engine

const engineEnv = process.env.UNSLOP_ENGINE_TESTS;
const engineArgs = engineEnv && engineEnv !== '1' ? ['--binary', engineEnv] : [];

test('with a real engine: the errors the engine reports before the fix are explained, and none are left after it', { skip: !posix || !engineEnv, timeout: 600_000 }, async () => {
  const first = copyDemo();
  const bytes = snapshot(first);
  const before = await json(['check', first, '--json', ...engineArgs]);
  assert.deepEqual(snapshot(first), bytes, 'the engine ran on a copy and wrote nothing into the project');
  assert.equal(before.doc.engine.ran, true);
  assert.equal(before.doc.engine.crashed, false);
  assert.equal(before.doc.engine.timed_out, false);
  assert.equal(before.doc.engine.only_engine, 0, 'the scan has an explanation for every error the engine gives');
  assert.ok(before.doc.engine.errors > 0);
  assert.equal(before.code, 1);

  const dir = copyDemo();
  await fix(dir);
  applyManualEdits(dir);
  const after = await json(['check', dir, '--json', ...engineArgs]);
  assert.equal(after.doc.engine.ran, true);
  assert.equal(after.doc.engine.errors, 0);
  assert.equal(after.doc.findings.filter((f) => f.severity === 'error').length, 0);
  assert.equal(after.code, 0);

  if (before.doc.binary.version === expected.engine.godot) {
    assert.equal(before.doc.engine.errors, expected.engine.errorsBefore);
    assert.equal(after.doc.engine.errors, expected.engine.errorsAfter);
  }
});

test('with a real engine: the patrol scene runs differently at other frame rates before the fix and the same after it', { skip: !posix || !engineEnv, timeout: 600_000 }, async () => {
  const verdicts = (doc) => Object.fromEntries(doc.probe.nodes.map((n) => [n.path.split('/').pop(), n.verdict]));
  const args = ['--scene', expected.probe.scene, ...engineArgs];

  const before = await json(['probe', copyDemo(), '--json', ...args]);
  assert.equal(before.code, 1, before.err);
  const failing = verdicts(before.doc);
  for (const [node, verdict] of Object.entries(expected.probe.before)) assert.equal(failing[node], verdict, `${node} before the fix`);

  const dir = copyDemo();
  await fix(dir);
  applyManualEdits(dir);
  const after = await json(['probe', dir, '--json', ...args]);
  assert.equal(after.code, 0, after.err);
  const steady = verdicts(after.doc);
  for (const [node, verdict] of Object.entries(expected.probe.after)) assert.equal(steady[node], verdict, `${node} after the fix`);
});
