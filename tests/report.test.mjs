// The session state and the report: what was fixed is what the first scan had and the last scan
// does not. No engine runs here.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeGodot, lib, runCli } from './helpers.mjs';

await lib('rules/index.mjs');
const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
const { compareWithBaseline, currentSession, fingerprint, readState, recordScan, SESSION_IDLE_MS, STATE_FILE } = await lib('state.mjs');
const { buildReport, lineOf, renderMarkdown } = await lib('report.mjs');
const { documentJson, findingJson, stableId, verificationLevel } = await lib('schema.mjs');
const { invocation } = await lib('cli/context.mjs');

const posix = process.platform !== 'win32';
const dirs = [];
delete process.env.UNSLOP_NO_STATE; // this file tests the session file; the rest of the suite runs without it
afterEach(() => {
  delete process.env.UNSLOP_NO_STATE;
  while (dirs.length) {
    const d = dirs.pop();
    try { chmodSync(d, 0o755); } catch { /* gone */ }
    rmSync(d, { recursive: true, force: true });
  }
});

function temp(prefix = 'unslop-report-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function project(files, features = '"4.2"') {
  const root = temp();
  const all = { 'project.godot': `config_version=5\n\n[application]\nconfig/name="Demo"\nconfig/features=PackedStringArray(${features})\n`, ...files };
  for (const [rel, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

const OLD = 'extends KinematicBody2D\nfunc f(data):\n\tvar x := data.value\n\treturn x\n';
const OLD_PLUS = `${OLD}func g():\n\treturn Input.is_action_pressed("fire")\n`;
const state = (root) => readState(root);
const scan = async (root, ...args) => runCli(['scan', root, '--no-color', ...args]);

test('the first scan that keeps a note says so on standard error, once, and not in JSON or with UNSLOP_NO_STATE', async () => {
  const root = project({ 'a.gd': OLD });
  const first = await runCli(['scan', root, '--no-color']);
  assert.equal(first.err, `Kept a note of this run in .unslop/state.json (git ignores it), so \`${invocation()} report ${root}\` can say what a fix changed. UNSLOP_NO_STATE=1 stops it.\n`, 'the command names the folder it was given');
  assert.ok(!first.out.includes('Kept a note'), 'the findings on standard output are only the findings');
  assert.equal((await runCli(['scan', root, '--no-color'])).err, '', 'the file is there now, so there is nothing to announce');
  const json = project({ 'a.gd': OLD });
  assert.equal((await runCli(['scan', json, '--json'])).err, '', 'a document on standard output is not followed by a note');
  assert.ok(existsSync(join(json, '.unslop', 'state.json')), 'the note is kept all the same');
  const partial = project({ 'a.gd': OLD });
  assert.equal((await runCli(['scan', partial, '--only', 'V001'])).err, '', 'a scan of some rules keeps nothing, so it says nothing');
  process.env.UNSLOP_NO_STATE = '1';
  const off = project({ 'a.gd': OLD });
  assert.equal((await runCli(['scan', off, '--no-color'])).err, '');
  assert.ok(!existsSync(join(off, '.unslop')), 'UNSLOP_NO_STATE leaves the project exactly as it was');
});

test('the first check says it too', { skip: !posix }, async () => {
  const bin = temp('unslop-fake-');
  const godot = fakeGodot(bin, { output: '' });
  const root = project({ 'a.gd': 'extends Node\n' });
  const first = await runCli(['check', root, '--binary', godot]);
  assert.equal(first.code, 0, first.err);
  assert.match(first.err, /^Kept a note of this run in \.unslop\/state\.json /);
  assert.equal((await runCli(['check', root, '--binary', godot])).err, '');
});

test('the first full scan starts the session and keeps what it found', async () => {
  const root = project({ 'a.gd': OLD });
  await scan(root);
  const s = state(root).session;
  assert.equal(s.target, '4.2');
  assert.deepEqual(s.baseline.findings.map((f) => f.id).sort(), ['T001', 'V001']);
  assert.equal(s.baseline.findings[0].file, 'a.gd');
  assert.equal(readFileSync(join(root, '.unslop', '.gitignore'), 'utf8'), '*\n', 'the folder ignores itself');
});

test('a later scan does not move the "before"', async () => {
  const root = project({ 'a.gd': OLD });
  await scan(root);
  const first = state(root).session.baseline.at;
  writeFileSync(join(root, 'a.gd'), 'extends Node\n');
  await scan(root);
  assert.equal(state(root).session.baseline.at, first);
  assert.equal(state(root).session.baseline.findings.length, 2);
});

test('a scan limited to some rules or files is not a "before"', async () => {
  const root = project({ 'a.gd': OLD });
  await scan(root, '--only', 'V001');
  assert.equal(existsSync(join(root, STATE_FILE)), false);
  await scan(root, '--files', 'a.gd');
  assert.equal(existsSync(join(root, STATE_FILE)), false);
});

test('UNSLOP_NO_STATE turns the writing off', async () => {
  process.env.UNSLOP_NO_STATE = '1';
  const root = project({ 'a.gd': OLD });
  const r = await scan(root);
  assert.equal(r.code, 1);
  assert.equal(existsSync(join(root, '.unslop')), false);
});

test('a damaged state file is ignored, not trusted and not fatal', async () => {
  const root = project({ 'a.gd': OLD });
  mkdirSync(join(root, '.unslop'));
  writeFileSync(join(root, STATE_FILE), '{ not json');
  const r = await scan(root);
  assert.equal(r.code, 1);
  assert.equal(state(root).session.baseline.findings.length, 2, 'the scan wrote a good one over it');
  writeFileSync(join(root, STATE_FILE), JSON.stringify({ schema: 99, session: { baseline: 'nonsense' } }));
  assert.equal(readState(root).session, null);
});

test('a folder that cannot be written to does not stop the scan', { skip: !posix || process.getuid?.() === 0 }, async () => {
  const root = project({ 'a.gd': OLD });
  chmodSync(root, 0o555);
  const r = await scan(root);
  assert.equal(r.code, 1);
  assert.match(r.out, /V001/);
});

test('a session that has been idle for half a day is replaced', async () => {
  const root = project({ 'a.gd': OLD });
  await scan(root);
  const s = state(root);
  s.session.updatedAt = new Date(Date.now() - SESSION_IDLE_MS - 60_000).toISOString();
  s.session.baseline.findings = [];
  mkdirSync(join(root, '.unslop'), { recursive: true });
  writeFileSync(join(root, STATE_FILE), JSON.stringify(s));
  assert.equal(currentSession(readState(root)), null);
  await scan(root);
  assert.equal(state(root).session.baseline.findings.length, 2, 'the new session has its own before');
});

test('what is gone from the first scan is fixed, whoever fixed it', async () => {
  const root = project({ 'a.gd': OLD });
  await scan(root);
  writeFileSync(join(root, 'a.gd'), 'extends CharacterBody2D\nfunc f(data):\n\tvar x := data.value\n\treturn x\n');
  const r = await runCli(['report', root]);
  assert.equal(r.code, 0);
  assert.match(r.out, /^## unslop-godot report: Demo · target Godot 4\.2/);
  assert.match(r.out, /\*\*Fixed \(1\)\*\*\n- a\.gd:1: `KinematicBody2D` is the Godot 3 name.*\. \[V001\]/);
  assert.match(r.out, /\*\*Safe fixes not made yet \(1\)\*\*\n`.* fix .*` makes it on its own\.\n- error a\.gd:3: `:=` needs a value with a known type.*\[T001\]/, 'a safe fix has a list of its own, so "Needs you" is only what a person decides');
  assert.ok(r.out.includes(` fix ${root}\` makes it on its own.`), 'and the command to make it names the folder the report was about');
  assert.ok(!r.out.includes('Needs you'), 'nothing is left for a person to decide');
  assert.ok(!r.out.includes('Worth knowing'));
  assert.match(r.out, /\*\*How this was checked:\*\* statically-verified: the tool read the code; no Godot ran it\. Scan \(Godot facts 4\.0 to 4\.7\.2, \d+ rules\)\.$/m);
});

test('a fixed line reads as a result, not as an instruction, unless the tool made the change', async () => {
  const fixedByHand = { id: 'V010', file: 'p.gd', line: 4, message: 'It was added in 4.3', note: 'Raise the project version', tier: 'review' };
  const fixedByTool = { ...fixedByHand, id: 'V001', tier: 'auto', note: 'Rename it to CharacterBody2D' };
  assert.equal(lineOf(fixedByHand, { fixed: true }), 'p.gd:4: It was added in 4.3. [V010]');
  assert.equal(lineOf(fixedByTool, { fixed: true }), 'p.gd:4: It was added in 4.3 → Rename it to CharacterBody2D. [V001]');
  assert.equal(lineOf(fixedByHand), 'p.gd:4: It was added in 4.3 → Raise the project version. [V010]');
});

test('the tool\'s own fixes are on the record, and the report says so', async () => {
  const root = project({ 'a.gd': OLD_PLUS });
  const r1 = await runCli(['fix', root, '--backup', '--no-color']);
  assert.equal(r1.code, 0, r1.err);
  assert.match(readFileSync(join(root, 'a.gd'), 'utf8'), /^extends CharacterBody2D/);
  assert.deepEqual(state(root).session.fixes.map((f) => f.id).sort(), ['T001', 'V001']);
  const r2 = await runCli(['report', root]);
  assert.match(r2.out, /\*\*Fixed \(2\)\*\*\n- a\.gd:1: .*→ .*\. \[V001\]\n- a\.gd:3: .*→ .*\. \[T001\]/);
  assert.match(r2.out, /\*\*Needs you \(1\)\*\*\nNo patch exists for these: the line says how to make the change by hand\.\n- error a\.gd:6: .*\[R002\]/);
  assert.match(r2.out, /- a\.gd:3: .* → Write `=` instead of `:=`\. \[T001\]/, 'the note is cut at its first sentence');
  assert.ok(!r2.out.includes('were not in the first scan'), 'nothing new came in');
});

// `var a := n` is refused, yet a RigidBody2D is behind `n`, so Godot types `a` and accepts `var z := a`.
// The fix writes `=`, and only then is `var z := a` refused: a mistake the first scan never saw.
const CASCADE = 'extends Node\n\nfunc _ready():\n\tvar n = RigidBody2D.new()\n\tvar a := n\n\tvar z := a\n\tprint(z)\n';

test('a fix of a mistake that the first fix uncovered is in the report, so every change is', async () => {
  const root = project({ 'a.gd': CASCADE }, '"4.3"');
  const r1 = await runCli(['fix', root, '--backup', '--no-color']);
  assert.equal(r1.code, 0, r1.err);
  assert.match(readFileSync(join(root, 'a.gd'), 'utf8'), /var a = n\n\tvar z = a\n/);
  assert.equal(state(root).session.baseline.findings.length, 1, 'the first scan saw one mistake');
  const r2 = await runCli(['report', root]);
  assert.match(r2.out, /\*\*Fixed \(2\)\*\*\n- a\.gd:5: .*\[T001\]\n- a\.gd:6: .*\[T001\]/);
});

test('a file put back by restore has nothing fixed in it, even a fix that was never in the first scan', async () => {
  const root = project({ 'a.gd': CASCADE }, '"4.3"');
  await runCli(['fix', root, '--backup', '--no-color']);
  const back = await runCli(['restore', root]);
  assert.equal(back.code, 0, back.err);
  assert.equal(readFileSync(join(root, 'a.gd'), 'utf8'), CASCADE);
  const r2 = await runCli(['report', root]);
  assert.ok(!r2.out.includes('**Fixed'), r2.out);
});

test('backup and restore take the project from --project, from any folder', async () => {
  const root = project({ 'a.gd': CASCADE }, '"4.3"');
  const elsewhere = project({ 'b.gd': 'extends Node\n' }, '"4.3"');
  const made = await runCli(['backup', '--project', root], { cwd: elsewhere });
  assert.equal(made.code, 0, made.err);
  const [stamp] = readdirSync(join(root, '.unslop', 'backups'));
  assert.ok(!existsSync(join(elsewhere, '.unslop', 'backups')), 'the folder the person stood in got no backup');
  assert.ok(made.out.includes(`restore ${stamp} ${root}\n`), `the hint names the project, so it works from here too:\n${made.out}`);
  writeFileSync(join(root, 'a.gd'), 'extends Node\n');
  const listed = await runCli(['restore', '--list', '--project', root], { cwd: elsewhere });
  assert.equal(listed.out, `${stamp}\n`);
  const back = await runCli(['restore', stamp, '--project', root], { cwd: elsewhere });
  assert.equal(back.code, 0, back.err);
  assert.equal(readFileSync(join(root, 'a.gd'), 'utf8'), CASCADE);
  await assert.rejects(runCli(['backup', '--project', join(root, 'nope')], { cwd: elsewhere }), /nope is not a file or folder/);
  await assert.rejects(runCli(['restore', '--list', '--project', temp()], { cwd: elsewhere }), /no project\.godot at or above/);
});

test('restore says what is wrong when there is no backup or none with that stamp, and --list says when it is empty', async () => {
  const root = project({ 'a.gd': CASCADE }, '"4.3"');
  const empty = await runCli(['restore', '--list', root]);
  assert.equal(empty.code, 0);
  assert.equal(empty.out, `No backups in this project yet. ${invocation()} backup ${root} makes one.\n`, 'an empty list says so');
  await assert.rejects(runCli(['restore', root]), { message: `there is no backup to restore. ${invocation()} backup ${root} makes one.` });
  await assert.rejects(runCli(['restore', '2099-01-01', root]), { message: `there is no backup to restore, so none called 2099-01-01. ${invocation()} backup ${root} makes one.` });
  const made = await runCli(['backup', root]);
  assert.equal(made.code, 0, made.err);
  await assert.rejects(runCli(['restore', '2099-01-01', root]), (e) => {
    assert.equal(e.message, `there is no backup called 2099-01-01. ${invocation()} restore --list ${root} lists them.`);
    assert.doesNotMatch(e.message, /ENOENT|manifest/, 'no file error and no internal file name');
    return true;
  });
  await assert.rejects(runCli(['restore', '2099-../../x', root]), /there is no backup called 2099-\.\.\/\.\.\/x/, 'a stamp is a name, never a path out of the folder');
  assert.match((await runCli(['restore', '--list', root])).out, /^\d{4}-[\w-]+\n$/, 'a list that has one still prints it alone');
});

test('the restore hint puts a path with a space in quotes', async () => {
  const root = project({ 'a.gd': CASCADE }, '"4.3"');
  mkdirSync(join(root, 'my game'));
  const made = await runCli(['backup', join(root, 'my game')]);
  assert.equal(made.code, 0, made.err);
  assert.ok(made.out.includes(` "${join(root, 'my game')}"\n`), made.out);
});

test('a file edited after the fix is judged by the first scan again', async () => {
  const root = project({ 'a.gd': CASCADE }, '"4.3"');
  await runCli(['fix', root, '--backup', '--no-color']);
  writeFileSync(join(root, 'a.gd'), CASCADE.replace('var z := a', 'var z = a').replace('var a := n', 'var a := n as RigidBody2D'));
  const r2 = await runCli(['report', root]);
  assert.match(r2.out, /\*\*Fixed \(1\)\*\*\n- a\.gd:5: .*\[T001\]/, 'only what the first scan had is gone');
});

test('a dry run leaves nothing on the record', async () => {
  const root = project({ 'a.gd': OLD });
  await runCli(['fix', root, '--dry-run']);
  assert.equal(existsSync(join(root, STATE_FILE)), false);
});

test('writing the report ends the session; --keep does not', async () => {
  const root = project({ 'a.gd': OLD });
  await scan(root);
  await runCli(['report', root, '--keep']);
  assert.ok(state(root).session, 'still there after --keep');
  await runCli(['report', root]);
  assert.equal(state(root).session, null);
  const again = await runCli(['report', root]);
  assert.ok(!again.out.includes('**Fixed'), 'nothing is claimed as fixed without a first scan');
});

test('a mistake whose line was edited but is still there is neither fixed nor new', async () => {
  const root = project({ 'a.gd': 'extends Node\nfunc f(data):\n\tvar x := data.value\n\treturn x\n' });
  await scan(root);
  writeFileSync(join(root, 'a.gd'), 'extends Node\nfunc f(data):\n\tvar x := data.value + 1\n\treturn x\n');
  const r = await runCli(['report', root, '--json']);
  const doc = JSON.parse(r.out);
  assert.equal(doc.report.fixed.length, 0);
  assert.equal(doc.report.new_since_first_scan, 0);
  assert.equal(doc.report.safe_fixes.length, 1, 'the `:=` fix is one the tool makes on its own');
  assert.equal(doc.report.needs_you.length, 0);
});

test('a mistake that came with later edits is counted as new', async () => {
  const root = project({ 'a.gd': 'extends Node\n' });
  await scan(root);
  writeFileSync(join(root, 'a.gd'), OLD);
  const r = await runCli(['report', root]);
  assert.match(r.out, /2 of these were not in the first scan: they came with later edits\./);
});

test('a finding that moved to another line is still the same finding', () => {
  const base = [{ key: 'V001|a.gd|extends KinematicBody2D', id: 'V001', file: 'a.gd', line: 1, message: 'm' }];
  const now = [{ id: 'V001', file: 'a.gd', line: 9, message: 'm', evidence: 'extends KinematicBody2D' }];
  const d = compareWithBaseline(base, now);
  assert.deepEqual([d.fixed.length, d.introduced.length], [0, 0]);
});

test('nothing found says so, and says what was checked', async () => {
  const root = project({ 'a.gd': 'extends Node\n' });
  const r = await runCli(['report', root]);
  assert.match(r.out, /Nothing found that this tool looks for\./);
  assert.match(r.out, /How this was checked/);
});

test('long lists are cut, with the way to see the rest', async () => {
  const body = 'extends Node\n' + Array.from({ length: 12 }, (_, i) => `func f${i}(data):\n\tvar x${i} := data.value\n`).join('');
  const root = project({ 'a.gd': body });
  const r = await runCli(['report', root, '--limit', '3']);
  assert.match(r.out, /\*\*Safe fixes not made yet \(12\)\*\*/);
  assert.match(r.out, /^- …and 9 more \(3 shown\)\. /m, 'the heading counts all of them and the cut says how many it shows');
  assert.ok(r.out.includes(` scan ${root}\` lists them all.`), 'the way to see the rest names the folder the report was about');
  assert.equal((r.out.match(/^- error a\.gd/gm) ?? []).length, 3);
  assert.equal((await runCli(['report', root, '--limit', '0'])).code, 2);
});

test('the report as JSON carries the text and the lists', async () => {
  const root = project({ 'a.gd': OLD });
  await scan(root);
  const doc = JSON.parse((await runCli(['report', root, '--json'])).out);
  assert.equal(doc.tool, 'unslop-godot');
  assert.equal(doc.schema, 1);
  assert.equal(doc.verification, 'statically-verified');
  assert.equal(doc.report.safe_fixes.length, 2, 'both are fixes the tool makes on its own');
  assert.equal(doc.report.needs_you.length, 0);
  assert.deepEqual(doc.report.advisories, []);
  assert.deepEqual(doc.report.safe_fixes.map((e) => e.safe), [true, true]);
  assert.match(doc.report.markdown, /^## unslop-godot report/);
  assert.equal(doc.findings.length, 2);
  assert.equal(doc.counts.error, 2);
});

test('an engine check that ran on these files is part of the report; once the files change it is out of date', { skip: !posix }, async () => {
  const bin = temp('unslop-fake-');
  const godot = fakeGodot(bin, { output: '' });
  const root = project({ 'a.gd': 'extends Node\n' });
  const c = await runCli(['check', root, '--binary', godot]);
  assert.equal(c.code, 0, c.err);
  const fresh = await runCli(['report', root, '--keep']);
  assert.match(fresh.out, /\*\*How this was checked:\*\* engine-verified: a real Godot loaded the files as they are now and printed no error\. Scan \(.*\); engine check with Godot 4\.2\.2: 1 script loaded, no errors\.$/m);
  writeFileSync(join(root, 'a.gd'), 'extends Node2D\n');
  const stale = await runCli(['report', root]);
  assert.match(stale.out, /statically-verified/);
  assert.match(stale.out, /engine check with Godot 4\.2\.2: out of date, the files changed after it ran\. Run `check` again/);
});

test('engine errors that the scan did not explain are in the report, those it did explain are not listed twice', { skip: !posix }, async () => {
  const bin = temp('unslop-fake-');
  const out = 'SCRIPT ERROR: Parse Error: Cannot infer the type of "x" variable because the value doesn\'t have a set type.\n          at: GDScript::reload (res://a.gd:3)\nSCRIPT ERROR: Parse Error: Expected end of statement after expression, found "Identifier" instead.\n          at: GDScript::reload (res://a.gd:4)\n@@UNSLOP_UNLOADED@@ res://a.gd\n';
  const godot = fakeGodot(bin, { output: out });
  const root = project({ 'a.gd': 'extends Node\nfunc f(data):\n\tvar x := data.value\n\tfoo bar\n' });
  await runCli(['check', root, '--binary', godot]);
  const r = await runCli(['report', root]);
  assert.equal((r.out.match(/Cannot infer the type/g) ?? []).length, 0, 'the scan words T001 its own way, once');
  assert.match(r.out, /a\.gd:4: Expected end of statement after expression/);
  assert.match(r.out, /engine check with Godot 4\.2\.2: 1 script loaded, 2 errors/);
});

test('verification is engine-verified only for a complete, fresh, error-free check with a binary that is not older', () => {
  const ok = { complete: true, relation: 'same', errors: 0 };
  assert.equal(verificationLevel(ok), 'engine-verified');
  assert.equal(verificationLevel({ ...ok, relation: 'newer' }), 'engine-verified');
  assert.equal(verificationLevel({ ...ok, relation: 'older' }), 'statically-verified');
  assert.equal(verificationLevel({ ...ok, errors: 1 }), 'statically-verified');
  assert.equal(verificationLevel({ ...ok, complete: false }), 'statically-verified');
  assert.equal(verificationLevel(ok, { fresh: false }), 'statically-verified');
  assert.equal(verificationLevel(null), 'statically-verified');
});

test('a finding keeps its id when its line moves, and loses it when its text changes', () => {
  assert.equal(stableId('V001', 'a.gd', 'extends KinematicBody2D', 'm'), stableId('V001', 'a.gd', 'extends KinematicBody2D', 'm'));
  assert.notEqual(stableId('V001', 'a.gd', 'extends KinematicBody2D', 'm'), stableId('V001', 'a.gd', 'extends Sprite', 'm'));
  assert.match(stableId('V001', 'a.gd', 'x', 'm'), /^f-[0-9a-f]{8}$/);
});

test('two findings that read the same still get two ids, the same two on every run', () => {
  const root = project({ 'a.gd': 'extends Node\nfunc _ready():\n\tOS.window_fullscreen = !OS.window_fullscreen\n' });
  const ids = () => {
    const p = openProject(root);
    return documentJson({ tool: '9.9.9', project: p, scan: scanProject(p) }).findings.filter((f) => f.rule === 'V013').map((f) => f.id);
  };
  const first = ids();
  assert.equal(first.length, 2, 'the property is named twice on the line');
  assert.notEqual(first[0], first[1]);
  assert.deepEqual(ids(), first);
});

test('a finding in JSON says where, what, why and the fix, in both path styles', async () => {
  const root = project({ 'a.gd': OLD });
  const p = openProject(root);
  const f = findingJson(scanProject(p).findings.find((x) => x.id === 'V001'));
  assert.equal(f.file, 'res://a.gd');
  assert.equal(f.path, 'a.gd');
  assert.equal(f.rule, 'V001');
  assert.equal(f.family, 'V');
  assert.equal(f.severity, 'error');
  assert.equal(f.source, 'static');
  assert.equal(f.fix.tier, 'auto');
  assert.equal(f.fix.auto, true);
  assert.ok(Array.isArray(f.fix.edits) && f.fix.edits.length === 1);
  assert.ok(f.why.length > 10);
  assert.equal(f.line, 1);
});

test('building a report without a session works from the scan alone', async () => {
  const root = project({ 'a.gd': OLD });
  const p = openProject(root);
  const doc = buildReport({ project: p, scan: scanProject(p), rules: 34, session: null, tool: '9.9.9' });
  assert.equal(doc.fixed.length, 0);
  assert.equal(doc.safeFixes.length + doc.needsYou.length, 2);
  assert.equal(doc.first, null);
  assert.equal(doc.newSinceFirstScan, null);
  assert.match(renderMarkdown(doc), /34 rules/);
});

test('the fingerprint changes with any script, scene or project.godot byte, and not with other files', () => {
  const root = project({ 'a.gd': 'extends Node\n', 'main.tscn': '[gd_scene format=3]\n', 'readme.txt': 'hi' });
  const f0 = fingerprint(openProject(root));
  writeFileSync(join(root, 'readme.txt'), 'changed');
  assert.equal(fingerprint(openProject(root)), f0);
  writeFileSync(join(root, 'main.tscn'), '[gd_scene format=3]\n\n');
  assert.notEqual(fingerprint(openProject(root)), f0);
});

test('recording a scan twice from code is the same as from the command', async () => {
  const root = project({ 'a.gd': OLD });
  const p = openProject(root);
  const r = scanProject(p);
  assert.equal(recordScan(p, r), true);
  assert.equal(recordScan(p, r, { full: false }), false);
});

// ---------------------------------------------------------------------------
// the report as the hand-back text (review round 3)

test('the report puts the fixes the tool makes apart from what a person decides, and errors before warnings, with the severity on every line', async () => {
  const root = project({
    'a.gd': 'extends CharacterBody2D\n\nfunc _physics_process(delta):\n\tvelocity.y += 9.8 * delta\n',
    'b.gd': 'extends Node\n\nfunc _ready():\n\treturn Input.is_action_pressed("fire")\n',
    'c.gd': 'extends KinematicBody2D\n',
    'd.gd': 'extends Node2D\n\nfunc _process(delta):\n\tposition.x += 5\n',
  });
  const r = await runCli(['report', root]);
  const heads = [...r.out.matchAll(/^\*\*(.*)\*\*/gm)].map((m) => m[1].replace(/:\*\*.*/, ':'));
  assert.deepEqual(heads, ['Safe fixes not made yet (1)', 'The tool can make these if you ask (1)', 'Needs you (2)', 'How this was checked:']);
  const needs = r.out.slice(r.out.indexOf('**Needs you'), r.out.indexOf('**How this'));
  const lines = needs.split('\n').filter((l) => l.startsWith('- '));
  assert.match(lines[0], /^- error b\.gd:4: /, 'the error that makes the game fail comes first, though its file is second');
  assert.match(lines[1], /^- warning a\.gd:4: /, 'the warning follows, though its file is first');
  assert.match(r.out, /^- error c\.gd:1: /m, 'a safe fix has its severity too');
});

test('a fix that changes what the code does is in a list of its own: the tool can make it, and a person does not have to', async () => {
  const root = project({ 'd.gd': 'extends Node2D\n\nfunc _process(delta):\n\tposition.x += 5\n' });
  const text = (await runCli(['report', root])).out;
  const section = text.slice(text.indexOf('**The tool can make these if you ask'), text.indexOf('**How this'));
  assert.match(section, /^\*\*The tool can make these if you ask \(1\)\*\*\nIt changes what the code does, so read the diff first: `.* fix --dry-run --tier review .*`\. The same command without --dry-run makes it\.\n- warning d\.gd:4: .*\[D001\]\n/);
  assert.doesNotMatch(text, /Needs you/, 'a fix the tool can make is not work for a person');
  const { report } = JSON.parse((await runCli(['report', root, '--json', '--keep'])).out);
  assert.equal(report.review_fixes.length, 1);
  assert.equal(report.review_fixes[0].kind, 'review');
  assert.deepEqual(report.needs_you, []);
  assert.deepEqual(report.safe_fixes, []);
});

test('a report says in words what its verification level means', async () => {
  const root = project({ 'a.gd': 'extends Node\n' });
  const text = (await runCli(['report', root])).out;
  assert.match(text, /\*\*How this was checked:\*\* statically-verified: the tool read the code; no Godot ran it\./);
  assert.doesNotMatch(text, /left to fix/, 'a report of a project nobody fixed never says that something is left');
  const doc = JSON.parse((await runCli(['report', root, '--json', '--keep'])).out);
  assert.match(doc.report.markdown, /statically-verified: the tool read the code; no Godot ran it\./, 'the JSON carries the same text');
});

test('a report that closes the session says so on standard error; --keep, --json and a report with no session say nothing', async () => {
  const root = project({ 'a.gd': OLD });
  await scan(root);
  const kept = await runCli(['report', root, '--keep']);
  assert.equal(kept.err, '', '--keep leaves the session open, and says nothing');
  const json = await runCli(['report', root, '--json', '--keep']);
  assert.equal(json.err, '');
  const closing = await runCli(['report', root]);
  assert.equal(closing.err, `That report closed the session: the next scan starts a new one, with a new first scan to compare against. \`${invocation()} report --keep ${root}\` leaves it open.\n`, 'the note is not part of the text that gets pasted');
  assert.ok(!closing.out.includes('closed the session'));
  const again = await runCli(['report', root]);
  assert.equal(again.err, '', 'there was no session left to close');
});
