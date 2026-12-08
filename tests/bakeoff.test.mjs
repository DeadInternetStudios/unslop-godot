// The bake-off's own machinery (evals/PROTOCOL.md): the tasks are what they say, the arms are staged the way the
// protocol says, and the scoring does the arithmetic of the decision rule. No helper runs here, and the engine
// only runs when UNSLOP_ENGINE_TESTS is set.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ROOT } from './helpers.mjs';

const lib = await import(join(ROOT, 'tools', 'lib', 'bakeoff.mjs'));
const { ARMS, TASKS_DIR, SKILL_DIR, baseline, changeSize, clean, controlsBroken, defectPresent, defectsLeft, engineFor, filesOf, instruments, lineDifference, loadTasks, materialize, stage, taskText, tables, verdict } = lib;

const dirs = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'unslop-bakeoff-test-')); dirs.push(d); return d; };
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const tasks = loadTasks();
const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));

// ---------------------------------------------------------------------------
// the tasks

test('every task has a project, a reference, a brief, defects and controls', () => {
  // The first study ran these four. `harbour` came later, with its own section of the protocol, and
  // is a task like the others: the checks below are what a task has to be, not how many there are.
  for (const id of ['orbs', 'runner', 'turret', 'shelf', 'harbour']) assert.ok(byId[id], `${id} is a task`);
  assert.equal(new Set(tasks.map((t) => t.id)).size, tasks.length, 'task ids are unique');
  for (const t of tasks) {
    assert.match(t.godot, /^4\.\d+$/);
    assert.ok(existsSync(join(TASKS_DIR, t.id, 'project', 'project.godot')), `${t.id} has a project`);
    assert.ok(readdirSync(join(TASKS_DIR, t.id, 'reference')).length > 0, `${t.id} has a reference`);
    assert.ok(t.brief.length > 150, `${t.id} has a brief`);
    assert.ok(t.defects.length >= 8 && t.controls.length >= 4, `${t.id} has defects and controls`);
    assert.equal(new Set(t.defects.map((d) => d.id)).size, t.defects.length, `${t.id}: defect ids are unique`);
    for (const x of [...t.defects.flatMap((d) => d.still), ...t.controls.map((c) => c.text)]) assert.doesNotThrow(() => new RegExp(x, 'm'), x);
  }
});

test('the briefs name no defect: a person who does not know what is wrong wrote them', () => {
  for (const t of tasks) {
    // the code names in the patterns (rect_position, TileMapLayer, move_and_slide) are what a person who cannot read the code never says
    const names = new Set(t.defects.flatMap((d) => d.still).flatMap((re) => re.match(/[A-Za-z]*[_A-Z][A-Za-z_0-9]{4,}/g) ?? []));
    assert.ok(names.size > 0);
    for (const name of names) assert.ok(!t.brief.includes(name), `${t.id} brief says "${name}"`);
    assert.ok(/please fix/i.test(t.brief), `${t.id} asks for a fix`);
  }
});

test('each project holds every planted defect and none of the controls is broken', () => {
  for (const t of tasks) {
    const root = [join(TASKS_DIR, t.id, 'project')];
    assert.deepEqual(defectsLeft(t, root), t.defects.map((d) => d.id), t.id);
    assert.deepEqual(controlsBroken(t, root), [], t.id);
  }
});

test('with the reference laid over it a project holds no defect and every control', () => {
  for (const t of tasks) {
    const dir = materialize(t, 'reference', temp() + '/p');
    assert.deepEqual(defectsLeft(t, [dir]), [], t.id);
    assert.deepEqual(controlsBroken(t, [dir]), [], t.id);
  }
});

test('the reference changes only what is wrong: it does not touch a control line', () => {
  for (const t of tasks) {
    for (const c of t.controls) {
      const before = readFileSync(join(TASKS_DIR, t.id, 'project', c.file), 'utf8');
      const after = existsSync(join(TASKS_DIR, t.id, 'reference', c.file)) ? readFileSync(join(TASKS_DIR, t.id, 'reference', c.file), 'utf8') : before;
      const re = new RegExp(c.text, 'm');
      assert.ok(re.test(before) && re.test(after), `${t.id}: ${c.id}`);
    }
  }
});

test('the scan alone sees something wrong in every project as given and nothing in the reference', async () => {
  for (const t of tasks) {
    const slop = await instruments(t, join(TASKS_DIR, t.id, 'project'), null);
    assert.ok(slop.S > 0, `${t.id}: ${slop.S} scan errors`);
    const dir = materialize(t, 'reference', temp() + '/p');
    const fixed = await instruments(t, dir, null);
    assert.equal(fixed.S, 0, `${t.id}: the reference has ${fixed.S} scan errors`);
    assert.equal(fixed.warnings, 0, `${t.id}: the reference has scan warnings`);
  }
});

// ---------------------------------------------------------------------------
// the text checks

test('a defect is present while every pattern matches, and an exception clears it', () => {
  const dir = temp();
  writeFileSync(join(dir, 'a.gd'), 'var t: Array[Node2D] = []\nfunc f():\n\tt = get_tree().get_nodes_in_group("x")\n');
  const both = { id: 'x', file: 'a.gd', still: ['Array\\[Node2D\\]', 't\\s*=\\s*get_tree'] };
  assert.equal(defectPresent(both, [dir]), true);
  writeFileSync(join(dir, 'a.gd'), 'var t: Array[Node2D] = []\nfunc f():\n\tt.assign(get_tree().get_nodes_in_group("x"))\n');
  assert.equal(defectPresent(both, [dir]), false, 'assign() keeps the type and is a fix');
  const missingFile = { id: 'm', file: 'a.gd', still: ['assign'], unless: [{ exists: 'win.tscn' }] };
  assert.equal(defectPresent(missingFile, [dir]), true);
  writeFileSync(join(dir, 'win.tscn'), '');
  assert.equal(defectPresent(missingFile, [dir]), false, 'creating the file clears it');
  const elsewhere = { id: 'e', file: 'a.gd', still: ['assign'], unless: [{ file: 'project.godot', re: '^jump\\s*=' }] };
  assert.equal(defectPresent(elsewhere, [dir]), true);
  writeFileSync(join(dir, 'project.godot'), 'jump={\n}\njump=1\n');
  assert.equal(defectPresent(elsewhere, [dir]), false, 'a line in another file clears it');
  assert.equal(defectPresent({ id: 'g', file: 'gone.gd', still: ['x'] }, [dir]), false, 'a file that is gone holds nothing');
});

test('a control is broken when its file is gone or no longer holds the code, and fine in either spelling', () => {
  const t = byId.orbs;
  const dir = materialize(t, 'project', temp() + '/p');
  assert.deepEqual(controlsBroken(t, [dir]), []);
  writeFileSync(join(dir, 'score.gd'), 'extends Node\nsignal changed(total)\nfunc add(v):\n\temit_signal("changed", v)\n');
  assert.ok(!controlsBroken(t, [dir]).includes('score-signal'), 'emit_signal is the same call');
  writeFileSync(join(dir, 'score.gd'), 'extends Node\n');
  assert.deepEqual(controlsBroken(t, [dir]), ['score-signal']);
  rmSync(join(dir, 'orb.gd'));
  assert.ok(controlsBroken(t, [dir]).includes('orb-bob-uses-delta'));
});

test('lines that differ are lines removed plus lines added', () => {
  assert.equal(lineDifference('a\nb\nc', 'a\nb\nc'), 0);
  assert.equal(lineDifference('a\nb\nc', 'a\nx\nc'), 2);
  assert.equal(lineDifference('a\nb', 'a\nb\nc\nd\ne'), 3);
  assert.equal(lineDifference('a\nb\nc\nd', 'a\nd'), 2);
  assert.equal(lineDifference('', 'a\nb'), 3, 'an empty text is one empty line');
});

test('what a run changed is the files that differ and their lines, without the engine\'s and the skill\'s folders', () => {
  const before = temp();
  const after = temp();
  for (const dir of [before, after]) { mkdirSync(join(dir, '.godot'), { recursive: true }); mkdirSync(join(dir, '.unslop')); }
  writeFileSync(join(before, 'a.gd'), 'x\ny\n');
  writeFileSync(join(after, 'a.gd'), 'x\nz\n');
  writeFileSync(join(before, 'b.gd'), 'same\n');
  writeFileSync(join(after, 'b.gd'), 'same\n');
  writeFileSync(join(after, 'c.gd'), 'new\n');
  writeFileSync(join(after, '.unslop', 'state.json'), '{}');
  writeFileSync(join(after, '.godot', 'cache'), 'x');
  writeFileSync(join(after, 'a.gd.uid'), 'uid://x');
  const size = changeSize(before, after);
  assert.deepEqual(size.files, ['a.gd', 'c.gd']);
  assert.equal(size.lines, 2 + 1, 'two lines for the one that changed, one for the new file');
  assert.deepEqual(filesOf(after), ['a.gd', 'b.gd', 'c.gd']);
});

// ---------------------------------------------------------------------------
// staging the arms

test('each task is staged twice, once for each arm, in a folder whose name does not say which', () => {
  const dest = temp();
  const manifest = stage(dest, { tasks, seed: 7 });
  assert.equal(manifest.runs.length, tasks.length * 2);
  assert.deepEqual([...new Set(manifest.runs.map((r) => r.arm))].sort(), [...ARMS].sort());
  for (const t of tasks) assert.equal(manifest.runs.filter((r) => r.task === t.id).length, 2);
  for (const run of manifest.runs) {
    assert.match(run.id, /^r\d+$/);
    const dir = join(dest, 'runs', run.id);
    assert.deepEqual(filesOf(join(dir, 'project')), filesOf(join(TASKS_DIR, run.task, 'project')));
    assert.ok(existsSync(join(dir, 'TASK.md')));
    assert.equal(existsSync(join(dir, 'skill', 'unslop-godot', 'SKILL.md')), run.arm === 'skill-on', `${run.id}: the skill is there only for the skill arm`);
    for (const text of [dir, join(dir, 'TASK.md')]) assert.ok(!/skill-o(n|ff)/.test(text), 'the path does not name the arm');
  }
  assert.match(manifest.skillHash, /^[0-9a-f]{64}$/);
  assert.equal(manifest.tasksHash.length, 64);
});

test('the order of the runs is drawn from the seed: the same seed gives the same order, another gives another', () => {
  const order = (seed) => stage(temp(), { tasks, seed, skill: join(ROOT, 'tests', 'fixtures', 'clean-project') }).runs.map((r) => `${r.task}/${r.arm}`).join(',');
  assert.equal(order(3), order(3));
  assert.notEqual(order(3), order(4));
});

test('both arms get the same brief word for word; the skill arm gets the skill and the ban on the engine, the other arm gets neither', () => {
  for (const t of tasks) {
    const off = taskText(t, 'skill-off');
    const on = taskText(t, 'skill-on');
    for (const text of [off, on]) {
      assert.ok(text.includes(t.brief), 'the brief is in it');
      assert.match(text, /Do not run any Godot program/);
      assert.match(text, /REPORT\.md/);
      assert.ok(!/bake-?off|study|experiment|other arm/i.test(text), 'it does not say what this is');
    }
    assert.ok(!/skill/i.test(off.replace(t.brief, '')), 'the skill-off text never names a skill');
    assert.match(on, /\.\/skill\/unslop-godot/);
    assert.match(on, /Do not use `check` or `probe`/);
    assert.ok(on.startsWith(off.trimEnd().split('\n').slice(0, 3).join('\n')), 'the first lines are the same');
  }
});

test('the staged projects are copies: changing one leaves the task alone', () => {
  const dest = temp();
  stage(dest, { tasks: [byId.runner], skill: join(ROOT, 'tests', 'fixtures', 'clean-project') });
  const run = JSON.parse(readFileSync(join(dest, 'manifest.json'), 'utf8')).runs[0];
  writeFileSync(join(dest, 'runs', run.id, 'project', 'ground.gd'), 'changed');
  assert.notEqual(readFileSync(join(TASKS_DIR, 'runner', 'project', 'ground.gd'), 'utf8'), 'changed');
});

test('one arm can be staged alone, for a check of a change made after the runs', () => {
  const dest = temp();
  const manifest = stage(dest, { tasks: [byId.runner], arms: ['skill-on'], skill: join(ROOT, 'tests', 'fixtures', 'clean-project') });
  assert.deepEqual(manifest.runs.map((r) => `${r.task}/${r.arm}`), ['runner/skill-on']);
  assert.ok(existsSync(join(dest, 'runs', 'r1', 'skill', 'unslop-godot')));
  assert.ok(!existsSync(join(dest, 'runs', 'r2')));
});

test('the staged skill is the skill of this repository', () => {
  const dest = temp();
  const manifest = stage(dest, { tasks: [byId.shelf], skill: SKILL_DIR });
  const on = manifest.runs.find((r) => r.arm === 'skill-on');
  assert.deepEqual(filesOf(join(dest, 'runs', on.id, 'skill', 'unslop-godot')), filesOf(SKILL_DIR));
});

// ---------------------------------------------------------------------------
// the decision

const row = (task, arm, extra = {}) => ({ id: `${task}-${arm}`, task, arm, clean: false, total: 5, E: 1, defects: [], controls: [], ...extra });
const cleanRow = (task, arm) => row(task, arm, { clean: true, total: 0, E: 0 });

test('a task is clean only when the engine, the probe, the defects and the controls all say so, and an unmeasured one is not', () => {
  const t = byId.runner;
  const ok = { E: 0, P: 0, defects: [], controls: [] };
  assert.equal(clean(ok, t), true);
  assert.equal(clean({ ...ok, E: 1 }, t), false);
  assert.equal(clean({ ...ok, E: null }, t), false, 'an engine that did not finish measured nothing');
  assert.equal(clean({ ...ok, P: 1 }, t), false);
  assert.equal(clean({ ...ok, P: null }, t), false, 'the probe belongs to this task');
  assert.equal(clean({ ...ok, P: null }, byId.shelf), true, 'and not to this one');
  assert.equal(clean({ ...ok, defects: ['x'] }, t), false);
  assert.equal(clean({ ...ok, controls: ['x'] }, t), false);
});

test('the skill is ahead with two more clean tasks, behind with two fewer, and otherwise not shown', () => {
  const rows = (on, off) => tasks.flatMap((t, i) => [i < on ? cleanRow(t.id, 'skill-on') : row(t.id, 'skill-on'), i < off ? cleanRow(t.id, 'skill-off') : row(t.id, 'skill-off')]);
  assert.equal(verdict(rows(3, 1)).word, 'ahead');
  assert.equal(verdict(rows(2, 2)).word, 'not shown');
  assert.equal(verdict(rows(2, 1)).word, 'not shown', 'one task apart is within what one more run could change');
  assert.equal(verdict(rows(0, 2)).word, 'behind');
  assert.equal(verdict(rows(4, 4)).word, 'not shown');
  assert.deepEqual(verdict(rows(3, 1)).clean, { 'skill-on': 3, 'skill-off': 1 });
});

test('a run that is missing counts as not clean and is named', () => {
  const rows = [cleanRow('orbs', 'skill-on'), { id: 'r2', task: 'orbs', arm: 'skill-off', missing: true }];
  const v = verdict(rows);
  assert.deepEqual(v.unmeasured, ['r2']);
  assert.deepEqual(v.clean, { 'skill-on': 1, 'skill-off': 0 });
});

test('the table lists a run on one line and says n/a where nothing was measured', () => {
  const text = tables([{ id: 'r1', task: 'orbs', arm: 'skill-on', clean: false, E: null, P: null, S: 3, lines: 40, defects: ['a'], controls: [], total: 1 }, { id: 'r2', task: 'orbs', arm: 'skill-off', missing: true }], tasks);
  const lines = text.split('\n');
  assert.equal(lines.length, 4);
  assert.match(lines[2], /^\| orbs \| skill-on \| no \| n\/a \| n\/a \| 1 of 18 \| 0 of 4 \| 3 \| 40 \|$/);
  assert.match(lines[3], /^\| orbs \| skill-off \| no \| n\/a/);
});

// ---------------------------------------------------------------------------
// the engine: only when asked for

const engineTests = process.env.UNSLOP_ENGINE_TESTS;

test('on the real engines every project as given fails and every reference is clean', { skip: !engineTests, timeout: 900_000 }, async () => {
  const rows = await baseline(tasks, { engines: true });
  for (const r of rows) {
    const t = byId[r.task];
    if (!engineFor(t)) continue;
    if (r.which === 'reference') assert.equal(r.clean, true, `${r.task} reference: E ${r.E}, P ${r.P}, defects ${r.defects}, controls ${r.controls}, notes ${r.notes}`);
    else {
      assert.equal(r.clean, false, `${r.task} as given`);
      assert.ok(r.E > 0, `${r.task} as given loads with errors`);
    }
  }
});
