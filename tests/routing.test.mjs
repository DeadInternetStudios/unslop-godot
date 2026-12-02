// The routing eval (evals/PROTOCOL.md): the prompts file is well formed, the staged files carry no answers, and
// the scoring counts what a model answered. No model runs here.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ROOT } from './helpers.mjs';

const routing = await import(join(ROOT, 'tools', 'lib', 'routing.mjs'));
const { NONE, descriptionHash, frontmatter, installedSkills, loadTriggers, recordLook, retiredReason, scoreRouting, selectPrompts, skillList, skillsIn, stage } = routing;

const dirs = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'unslop-routing-test-')); dirs.push(d); return d; };
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const skills = [{ name: 'real', description: 'Use it for real things.' }];
const write = (data) => { const f = join(temp(), 'triggers.json'); writeFileSync(f, JSON.stringify(data)); return f; };
const base = (prompts, distractors = [{ name: 'other', description: 'Something else.' }]) => ({ version: 1, distractors, prompts });
const prompt = (id, expect, set = 'tune', extra = {}) => ({ id, set, text: `message ${id}`, expect, ...extra });

test('the description of a SKILL.md is read whether it is plain or folded', () => {
  assert.deepEqual(frontmatter('---\nname: a\ndescription: Plain words.\n---\nbody'), { name: 'a', description: 'Plain words.' });
  assert.equal(frontmatter('---\nname: a\ndescription: >-\n  One line\n  and the next.\nlicense: MIT\n---\n').description, 'One line and the next.');
  assert.equal(frontmatter('---\ndescription: "Quoted: yes"\n---\n').description, 'Quoted: yes');
  assert.deepEqual(frontmatter('no front matter'), {});
});

test('the skill of this repository is read from skills/', () => {
  const list = installedSkills();
  assert.deepEqual(list.map((s) => s.name), ['unslop-godot']);
  assert.match(list[0].description, /^Find and fix the mistakes AI assistants make in Godot code/);
  assert.ok(list[0].description.length > 400);
});

test('the prompts of the repository are well formed and cover the cases the protocol names', () => {
  const triggers = loadTriggers();
  const tune = triggers.prompts.filter((p) => p.set === 'tune');
  assert.ok(tune.length >= 40, `${tune.length} tune prompts`);
  const mine = tune.filter((p) => p.expect === 'unslop-godot');
  assert.ok(mine.length >= 20);
  assert.ok(tune.filter((p) => p.expect === null).length >= 8, 'messages for no skill');
  assert.ok(tune.filter((p) => p.near === 'unslop-godot').length >= 8, 'near misses');
  assert.equal(triggers.distractors.length, 8);
  assert.ok(triggers.distractors.some((d) => d.name === 'godot-builder'), 'a skill that builds, the nearest neighbour');
  assert.equal(new Set(triggers.prompts.map((p) => p.id)).size, triggers.prompts.length);
  for (const p of triggers.prompts.filter((x) => x.set.startsWith('holdout'))) assert.ok(p.writer, `${p.id} says who wrote it`);
});

test('a prompts file that would make the list say two things, or score nothing, is refused', () => {
  assert.throws(() => loadTriggers(write(base([prompt('a', 'real')], [{ name: 'real', description: 'x' }])), { skills }), /has the name of a skill in skills/);
  assert.throws(() => loadTriggers(write(base([prompt('a', 'real')], [{ name: 'o', description: 'x' }, { name: 'o', description: 'y' }])), { skills }), /another distractor/);
  assert.throws(() => loadTriggers(write(base([prompt('a', 'nothing')])), { skills }), /not a skill or a distractor/);
  assert.throws(() => loadTriggers(write(base([prompt('a', 'real'), prompt('a', null)])), { skills }), /used twice/);
  assert.throws(() => loadTriggers(write(base([prompt('a', 'real', 'dev')])), { skills }), /set is/);
  assert.throws(() => loadTriggers(write(base([prompt('a', 'real', 'tune', { near: 'other' })])), { skills }), /near "other" is not a skill/);
  assert.throws(() => loadTriggers(write(base([{ id: 'a', set: 'tune', text: ' ', expect: null }])), { skills }), /message is empty/);
  assert.doesNotThrow(() => loadTriggers(write(base([prompt('a', 'real'), prompt('b', 'other'), prompt('c', null)])), { skills }));
  assert.throws(() => selectPrompts({ prompts: [prompt('a', 'real')] }, 'holdout'), /holdout set holds no messages/);
});

test('a later holdout set has its own name, and a set that was read to change the description is marked retired', () => {
  const triggers = { ...base([prompt('a', 'real', 'holdout'), prompt('b', null, 'holdout-2'), prompt('c', 'other', 'tune')]), sets: { holdout: { retired: 'Its misses were read.' } } };
  assert.deepEqual(selectPrompts(triggers, 'holdout-2').map((p) => p.id), ['b']);
  assert.deepEqual(selectPrompts(triggers, 'all').map((p) => p.id), ['a', 'b', 'c']);
  assert.throws(() => selectPrompts(triggers, 'dev'), /--set is a set of the prompts file/);
  assert.equal(retiredReason(triggers, 'holdout'), 'Its misses were read.');
  assert.equal(retiredReason(triggers, 'holdout-2'), null);
  const answers = { 'p-1': 'real' };
  assert.equal(scoreRouting(triggers, answers, { set: 'holdout', skills, ids: { 'p-1': 'a' } }).retired, 'Its misses were read.');
  assert.equal(scoreRouting(triggers, { 'p-1': 'none' }, { set: 'holdout-2', skills, ids: { 'p-1': 'b' } }).retired, null);
  assert.doesNotThrow(() => loadTriggers(write(base([prompt('a', 'real', 'holdout-2')])), { skills }));
  assert.throws(() => loadTriggers(write(base([prompt('a', 'real', 'holdout 2')])), { skills }), /set is/);
  assert.equal(stage(temp(), { set: 'holdout', file: write({ ...triggers }), skills }).retired, 'Its misses were read.');
});

test('the list a model chooses from is alphabetical and nothing marks which skill is real', () => {
  const list = skillList(base([]), skills);
  assert.deepEqual(list.map((s) => s.name), ['other', 'real']);
  assert.deepEqual(Object.keys(list[0]), ['name', 'description']);
  assert.equal(descriptionHash(list), descriptionHash([...list].reverse().sort((a, b) => a.name.localeCompare(b.name))));
  assert.notEqual(descriptionHash(list), descriptionHash([{ name: 'other', description: 'Something else.' }, { name: 'real', description: 'Use it for other things.' }]));
});

test('staging writes the messages without their answers, shuffled and renumbered, and a key to map them back', () => {
  const file = write(base(Array.from({ length: 12 }, (_, i) => prompt(`t${i}`, i % 2 ? 'real' : null))));
  const dest = temp();
  const made = stage(dest, { file, skills });
  assert.equal(made.prompts, 12);
  assert.equal(made.skills, 2);
  const prompts = JSON.parse(readFileSync(join(dest, 'prompts.json'), 'utf8'));
  assert.deepEqual(Object.keys(prompts[0]), ['id', 'text']);
  assert.deepEqual(prompts.map((p) => p.id), Array.from({ length: 12 }, (_, i) => `p-${String(i + 1).padStart(3, '0')}`));
  const ids = JSON.parse(readFileSync(join(dest, 'ids.json'), 'utf8'));
  assert.equal(new Set(Object.values(ids)).size, 12);
  assert.notDeepEqual(prompts.map((p) => p.text), Array.from({ length: 12 }, (_, i) => `message t${i}`), 'the order is not the order of the file');
  for (const name of readdirSync(dest).filter((n) => n !== 'ids.json')) assert.ok(!/real|expect|near/.test(readFileSync(join(dest, name), 'utf8').replace(/Use it for real things\./, '').replace(/"name": "real"/, '')), `${name} carries no answer`);
  assert.ok(existsSync(join(dest, 'ask.md')));
});

test('other skills can be put in the list: a link to a folder counts, a folder without a SKILL.md does not, and a name already listed keeps its description', () => {
  const root = temp();
  const real = join(temp(), 'linked');
  mkdirSync(real);
  writeFileSync(join(real, 'SKILL.md'), '---\nname: linked\ndescription: Reached through a link.\n---\n');
  mkdirSync(join(root, 'plain'));
  writeFileSync(join(root, 'plain', 'SKILL.md'), '---\nname: plain\ndescription: >-\n  A plain one.\n---\n');
  mkdirSync(join(root, 'real'));
  writeFileSync(join(root, 'real', 'SKILL.md'), '---\nname: real\ndescription: A copy that must lose.\n---\n');
  mkdirSync(join(root, 'empty'));
  symlinkSync(real, join(root, 'linked'));
  const extras = skillsIn(root);
  assert.deepEqual(extras.map((s) => s.name), ['linked', 'plain', 'real']);
  assert.equal(extras[1].description, 'A plain one.');
  const list = skillList(base([]), skills, extras);
  assert.deepEqual(list.map((s) => s.name), ['linked', 'other', 'plain', 'real']);
  assert.equal(list.find((s) => s.name === 'real').description, 'Use it for real things.');
  assert.throws(() => skillsIn(join(root, 'nowhere')), /does not exist/);
  const file = write(base([prompt('a', 'real'), prompt('b', null)]));
  const dest = temp();
  assert.equal(stage(dest, { file, skills, extras }).skills, 4);
  const result = scoreRouting(JSON.parse(readFileSync(file, 'utf8')), { 'p-1': 'plain', 'p-2': 'none' }, { skills, extras, ids: { 'p-1': 'a', 'p-2': 'b' } });
  assert.deepEqual(result.unlisted, []);
  assert.deepEqual(result.wrong.map((w) => [w.id, w.expect, w.got]), [['a', 'real', 'plain']]);
});

test('scoring counts each answer, a typo is a miss, and precision and recall come from the same counts', () => {
  const triggers = base([prompt('a', 'real'), prompt('b', 'real'), prompt('c', 'other'), prompt('d', null), prompt('e', null, 'tune', { near: 'real' })]);
  const ids = { 'p-1': 'a', 'p-2': 'b', 'p-3': 'c', 'p-4': 'd', 'p-5': 'e' };
  const result = scoreRouting(triggers, { 'p-1': 'real', 'p-2': 'none', 'p-3': 'real', 'p-4': 'none', 'p-5': 'reall' }, { skills, ids });
  assert.equal(result.correct, 2);
  assert.equal(result.prompts, 5);
  assert.equal(result.accuracy, 0.4);
  assert.deepEqual(result.classes.real, { tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
  assert.deepEqual(result.classes.other, { tp: 0, fp: 0, fn: 1, precision: null, recall: 0 });
  assert.deepEqual(result.classes[NONE], { tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
  assert.deepEqual(result.unlisted, [{ id: 'e', got: 'reall' }]);
  assert.deepEqual(result.wrong.map((w) => [w.id, w.expect, w.got, w.near]), [['b', 'real', 'none', null], ['c', 'other', 'real', null], ['e', 'none', 'reall', 'real']]);
  const partial = scoreRouting(triggers, { 'p-1': 'real' }, { skills, ids });
  assert.deepEqual(partial.unanswered, ['b', 'c', 'd', 'e']);
});

test('each score of the holdout set is written down, and the tune set is not', () => {
  const file = join(temp(), 'looks.tsv');
  const holdout = { set: 'holdout', descriptions: 'abc123def456', correct: 7, prompts: 10 };
  assert.equal(recordLook({ ...holdout, set: 'tune' }, { file }), null);
  assert.equal(existsSync(file), false);
  assert.equal(recordLook(holdout, { file, label: 'model a' }), 1);
  assert.equal(recordLook(holdout, { file, label: 'model b' }), 2);
  assert.equal(recordLook({ ...holdout, set: 'holdout-2' }, { file, label: 'model c' }), 1, 'looks are counted for each set');
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^\d{4}-\d\d-\d\dT[\d:.]+Z\tholdout\tabc123def456\t7\/10\tmodel b$/);
});
