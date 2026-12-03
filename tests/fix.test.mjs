// The fixer must not break a project that loaded before. Every test here builds a throwaway
// project, runs `applyFixes` on it and looks at the bytes on disk afterwards.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fixFiles, projectGodot } from './harness.mjs';
import { lib, runCli } from './helpers.mjs';

const { applyFixes } = await lib('fix/apply.mjs');
const { planFixes, forbiddenReason } = await lib('fix/plan.mjs');
const { createBackup, restoreBackup } = await lib('fix/backup.mjs');
const { defineRule } = await lib('rules/registry.mjs');
await lib('rules/index.mjs');

// Rules that exist only here, to make the fixer face fixes that do harm.
defineRule({
  id: 'Z901', family: 'Z', title: 'test: a fix that breaks the syntax', severity: 'error', confidence: 'high', tier: 'auto', summary: 'test only',
  check(ctx, rule) {
    for (const n of ctx.nodes('Name')) {
      if (n.name === 'break_syntax') ctx.report(rule, { node: n, message: 'test', fix: { tier: 'auto', edits: [{ s: n.s, e: n.e, text: 'break_syntax (((' }] } });
    }
  },
});
defineRule({
  id: 'Z902', family: 'Z', title: 'test: a fix that leaves the finding in place', severity: 'error', confidence: 'high', tier: 'auto', summary: 'test only',
  check(ctx, rule) {
    for (const n of ctx.nodes('Name')) {
      if (n.name === 'still_here') ctx.report(rule, { node: n, message: 'test', fix: { tier: 'auto', edits: [{ s: n.s, e: n.e, text: 'still_here' }] } });
    }
  },
});

// A fix that writes more than one line. The text says `\n`, as every rule does.
defineRule({
  id: 'Z910', family: 'Z', title: 'test: a fix that adds a line', severity: 'error', confidence: 'high', tier: 'auto', summary: 'test only',
  check(ctx, rule) {
    for (const n of ctx.nodes('Name')) {
      if (n.name === 'add_a_line') ctx.report(rule, { node: n, message: 'test', fix: { tier: 'auto', edits: [{ s: n.s, e: n.e, text: 'added_one()\n\tadded_two()' }] } });
    }
  },
});

// A rule whose fix uncovers findings further down: `<id>_a` is fixed to `<id>_b`, and while no
// `<id>_a` is left, every `<id>_x` is a finding (with a fix to `<id>_y` when `fixX` is set).
function cascadeRule(id, { cascades, fixX }) {
  const word = id.toLowerCase();
  defineRule({
    id, family: 'Z', title: 'test: a fix that uncovers findings below it', severity: 'error', confidence: 'high', tier: 'auto', summary: 'test only', cascades,
    check(ctx, rule) {
      const names = ctx.nodes('Name');
      const hasA = names.some((n) => n.name === `${word}_a`);
      for (const n of names) {
        if (n.name === `${word}_a`) ctx.report(rule, { node: n, message: 'test', fix: { tier: 'auto', edits: [{ s: n.s, e: n.e, text: `${word}_b` }] } });
        else if (n.name === `${word}_x` && !hasA) ctx.report(rule, { node: n, message: 'test', fix: fixX ? { tier: 'auto', edits: [{ s: n.s, e: n.e, text: `${word}_y` }] } : undefined });
      }
    },
  });
}
cascadeRule('Z903', { cascades: true, fixX: true });
cascadeRule('Z904', { cascades: false, fixX: true });
cascadeRule('Z905', { cascades: true, fixX: false });

// Two rules for a harm that only shows over all the passes. Fixing `z906_a` uncovers findings of
// Z907 that were hidden while it stood; the next pass fixes one of them and cannot fix the other.
// Each pass is no worse than the one before, but the file ends with more Z907 than it began with.
defineRule({
  id: 'Z906', family: 'Z', title: 'test: a fix that hides findings of another rule', severity: 'error', confidence: 'high', tier: 'auto', summary: 'test only',
  check(ctx, rule) {
    for (const n of ctx.nodes('Name')) {
      if (n.name === 'z906_a') ctx.report(rule, { node: n, message: 'test', fix: { tier: 'auto', edits: [{ s: n.s, e: n.e, text: 'z906_b' }] } });
    }
  },
});
defineRule({
  id: 'Z907', family: 'Z', title: 'test: findings that were hidden by another rule', severity: 'error', confidence: 'high', tier: 'auto', summary: 'test only',
  check(ctx, rule) {
    const names = ctx.nodes('Name');
    if (names.some((n) => n.name === 'z906_a')) return;
    for (const n of names) {
      if (n.name === 'z907_a') ctx.report(rule, { node: n, message: 'test', fix: { tier: 'auto', edits: [{ s: n.s, e: n.e, text: 'z907_b' }] } });
      else if (n.name === 'z907_h') ctx.report(rule, { node: n, message: 'test' });
    }
  },
});

const SLOP = 'extends KinematicBody2D\n\nexport var hp = 3\n\nfunc _ready():\n\tprint(hp)\n';
const FIXED = 'extends CharacterBody2D\n\n@export var hp = 3\n\nfunc _ready():\n\tprint(hp)\n';

const roots = [];
function makeProject(files, { git = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-fix-'));
  roots.push(root);
  const all = { 'project.godot': projectGodot('4.3'), ...files };
  for (const [rel, text] of Object.entries(all)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  if (git) {
    run(root, 'init', '-q');
    run(root, 'add', '-A');
    run(root, 'commit', '-qm', 'start');
  }
  return root;
}

// The tests must not depend on, or run, the hooks and settings of whoever runs them.
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };

function run(root, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, encoding: 'utf8', env: GIT_ENV });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

function snapshot(root) {
  const out = {};
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === '.git') continue;
      const abs = join(d, name);
      if (statSync(abs).isDirectory()) walk(abs);
      else out[relative(root, abs).split(sep).join('/')] = readFileSync(abs).toString('base64');
    }
  };
  walk(root);
  return out;
}

const read = (root, rel) => readFileSync(join(root, rel), 'utf8');

test.after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

test('a clean git tree lets a fix through, and git shows exactly the change', () => {
  const root = makeProject({ 'a.gd': SLOP }, { git: true });
  const result = applyFixes(root, {});
  assert.equal(result.refused, null);
  assert.equal(read(root, 'a.gd'), FIXED);
  assert.equal(result.safety.via, 'clean git tree');
  assert.equal(run(root, 'status', '--porcelain').trim(), 'M a.gd');
});

test('the undo line of a fix in a clean git tree names the files the fix changed, and the folder when it is run from elsewhere', async () => {
  const root = makeProject({ 'a.gd': SLOP, 'b.gd': SLOP, 'c.gd': 'extends Node\n\nfunc _ready():\n\tpass\n' }, { git: true });
  const elsewhere = mkdtempSync(join(tmpdir(), 'unslop-fix-elsewhere-'));
  roots.push(elsewhere);
  const there = await runCli(['fix', root], { cwd: elsewhere });
  assert.equal(there.code, 0, there.err);
  const undo = /^Undo: `git (.*)` \(the tree was clean before, and this touches only the files the fix changed\)\.$/m.exec(there.out);
  assert.ok(undo, there.out);
  assert.equal(undo[1], `-C ${root} checkout -- a.gd b.gd`, 'the folder is named, and so are the two files that changed and not the one that did not');
  writeFileSync(join(root, 'c.gd'), 'extends Node\n\nfunc _ready():\n\tpass # my edit, made after the fix\n');
  run(root, ...undo[1].split(' '));
  assert.equal(read(root, 'a.gd'), SLOP, 'the printed line puts the fixed files back');
  assert.match(read(root, 'c.gd'), /my edit/, 'and leaves an edit of someone else alone, which `git checkout -- .` did not');

  const own = makeProject({ 'a.gd': SLOP }, { git: true });
  const here = await runCli(['fix'], { cwd: own });
  assert.match(here.out, /^Undo: `git checkout -- a\.gd` /m, 'run in the folder, the line is bare');
});

test('after a fix with nothing left to find, the closing sentence says what the scan cannot know and what does', async () => {
  const root = makeProject({ 'a.gd': SLOP }, { git: true });
  const r = await runCli(['fix', root, '--no-color']);
  assert.equal(r.code, 0, r.err);
  const last = r.out.trimEnd().split('\n').at(-1);
  assert.match(last, /^No errors left in the scan\. .* check .* has a real Godot load the project, which finds more\.$/);
  assert.doesNotMatch(r.out, /No errors left to find without the engine/);
});

test('uncommitted changes in git stop a fix and nothing is written', () => {
  const root = makeProject({ 'a.gd': SLOP, 'b.gd': SLOP }, { git: true });
  writeFileSync(join(root, 'b.gd'), `${SLOP}# my unsaved thought\n`);
  const before = snapshot(root);
  const result = applyFixes(root, {});
  assert.equal(result.refused?.code, 'dirty');
  assert.match(result.refused.message, /uncommitted changes/);
  assert.deepEqual(snapshot(root), before);
});

// Git can put back only what it knows. A script it has never seen, a rename that is staged and a file
// that was deleted are all changes it cannot undo for the fix, so each of them stops the run.
test('uncommitted changes in git include scripts git does not know yet, and the refusal names every file', () => {
  const root = makeProject({ 'a.gd': SLOP, 'b.gd': SLOP, 'c.gd': SLOP, 'd.gd': SLOP }, { git: true });
  writeFileSync(join(root, 'new.gd'), SLOP);
  run(root, 'mv', 'b.gd', 'moved.gd');
  rmSync(join(root, 'c.gd'));
  const before = snapshot(root);
  const result = applyFixes(root, {});
  assert.equal(result.refused?.code, 'dirty');
  assert.deepEqual([...result.refused.dirtyFiles].sort(), ['c.gd', 'moved.gd', 'new.gd']);
  assert.deepEqual(snapshot(root), before);
  const only = makeProject({ 'a.gd': SLOP }, { git: true });
  writeFileSync(join(only, 'new.gd'), SLOP);
  assert.equal(applyFixes(only, {}).refused?.code, 'dirty', 'a script git has never seen is enough');
});

test('a clean git tree is judged for the project folder, and the tool\'s own folder does not count', () => {
  const root = makeProject({ 'game/project.godot': projectGodot('4.3'), 'game/a.gd': SLOP, 'game/b.gd': SLOP, 'notes.txt': 'one\n' }, { git: true });
  const game = join(root, 'game');
  writeFileSync(join(root, 'notes.txt'), 'two\n');
  mkdirSync(join(game, '.unslop'));
  writeFileSync(join(game, '.unslop', 'state.json'), '{}\n');
  const result = applyFixes(game, { scope: new Set(['a.gd']) });
  assert.equal(result.refused, null, 'a file outside the project folder and the tool\'s own folder are not changes to the project');
  assert.equal(result.safety.via, 'clean git tree');
  assert.equal(read(game, 'a.gd'), FIXED);
  writeFileSync(join(game, 'b.gd'), `${SLOP}# mine\n`);
  const again = applyFixes(game, {});
  assert.equal(again.refused?.code, 'dirty');
  assert.deepEqual(again.refused.dirtyFiles.sort(), ['a.gd', 'b.gd'], 'the names are relative to the project folder, not the repository');
});

test('outside git a fix needs a backup, and --allow-dirty is the way around it', () => {
  const root = makeProject({ 'a.gd': SLOP });
  const before = snapshot(root);
  const refused = applyFixes(root, {});
  assert.equal(refused.refused?.code, 'no-git');
  assert.deepEqual(snapshot(root), before);
  const allowed = applyFixes(root, { allowDirty: true });
  assert.equal(allowed.refused, null);
  assert.equal(read(root, 'a.gd'), FIXED);
});

test('--backup saves the exact bytes first and restore puts them back', () => {
  const root = makeProject({ 'a.gd': SLOP, 'b.gd': 'extends Node\n' });
  const before = snapshot(root);
  const result = applyFixes(root, { backupFirst: true });
  assert.equal(result.safety.via, 'backup');
  assert.equal(read(root, 'a.gd'), FIXED);
  const restored = restoreBackup(root, result.safety.backup);
  assert.deepEqual(restored.restored, ['a.gd']);
  const after = snapshot(root);
  for (const key of Object.keys(before)) assert.equal(after[key], before[key], key);
});

test('an existing backup of the current bytes counts as the undo button', () => {
  const root = makeProject({ 'a.gd': SLOP });
  const made = createBackup(root);
  const result = applyFixes(root, {});
  assert.equal(result.refused, null);
  assert.equal(result.safety.backup, made.stamp);
});

test('a dry run writes nothing and still reports the fixes', () => {
  const root = makeProject({ 'a.gd': SLOP }, { git: true });
  const before = snapshot(root);
  const result = applyFixes(root, { dryRun: true });
  assert.deepEqual(snapshot(root), before);
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].after, FIXED);
});

test('the second run changes nothing and leaves no temporary files', () => {
  const root = makeProject({ 'a.gd': SLOP }, { git: true });
  applyFixes(root, {});
  const again = applyFixes(root, { allowDirty: true });
  assert.equal(again.files.length, 0);
  assert.deepEqual(Object.keys(snapshot(root)).filter((k) => k.includes('unslop-tmp')), []);
});

test('addons, import files, uid files and project.godot are never written', () => {
  const sibling = SLOP.replace('CharacterBody2D', 'KinematicBody2D');
  const root = makeProject({
    'a.gd': SLOP,
    'addons/tool/old.gd': sibling,
    'old.gd.uid': 'uid://abc\n',
    'icon.png.import': '[remap]\nimporter="texture"\n',
  }, { git: true });
  const forbidden = ['addons/tool/old.gd', 'old.gd.uid', 'icon.png.import', 'project.godot'];
  const before = snapshot(root);
  const result = applyFixes(root, { tiers: ['auto', 'review'] });
  const after = snapshot(root);
  for (const rel of forbidden) assert.equal(after[rel], before[rel], `${rel} changed`);
  assert.equal(read(root, 'a.gd'), FIXED);
  assert.deepEqual(result.files.map((f) => f.rel), ['a.gd']);
  for (const rel of forbidden) assert.ok(forbiddenReason(rel), `${rel} should be forbidden`);
});

test('the planner refuses a finding in a forbidden path even if a rule offers a fix', () => {
  const root = makeProject({ 'a.gd': SLOP });
  const finding = { id: 'V001', file: 'addons/x/y.gd', line: 1, fix: { tier: 'auto', edits: [{ start: 0, end: 1, text: 'x' }], fileHash: 'h' } };
  const plan = planFixes([finding], { scripts: new Map() }, { tiers: ['auto'] });
  assert.equal(plan.files.length, 0);
  assert.match(plan.skipped[0].reason, /addons/);
  assert.ok(root);
});

test('a file that changes between the scan and the write stops the whole run', () => {
  const root = makeProject({ 'a.gd': SLOP, 'b.gd': SLOP });
  const result = applyFixes(root, {
    allowDirty: true,
    beforeWrite: () => writeFileSync(join(root, 'b.gd'), `${SLOP}# edited meanwhile\n`),
  });
  assert.equal(result.refused?.code, 'changed');
  assert.equal(read(root, 'a.gd'), SLOP);
  assert.equal(read(root, 'b.gd'), `${SLOP}# edited meanwhile\n`);
});

test('a file that is not plain UTF-8 is left alone and the rest is fixed', () => {
  const root = makeProject({ 'a.gd': SLOP });
  const odd = Buffer.concat([Buffer.from('extends KinematicBody2D\n# '), Buffer.from([0xe9, 0xe8]), Buffer.from('\n')]);
  writeFileSync(join(root, 'latin.gd'), odd);
  const result = applyFixes(root, { allowDirty: true });
  assert.equal(read(root, 'a.gd'), FIXED);
  assert.ok(readFileSync(join(root, 'latin.gd')).equals(odd));
  assert.ok(result.skipped.some((s) => s.file === 'latin.gd' && /UTF-8/.test(s.reason)));
});

test('line endings, a byte order mark and spacing outside the patch stay exactly as they were', () => {
  const text = '\uFEFFextends KinematicBody2D\r\n\r\nexport var hp = 3   \r\n\r\n\tfunc_with_tab_indented_comment_ok = 1\r\nfunc _ready():\r\n\tprint(hp)\r\n';
  const root = makeProject({ 'crlf.gd': text });
  const result = applyFixes(root, { allowDirty: true });
  const want = text.replace('KinematicBody2D', 'CharacterBody2D').replace('export var', '@export var');
  assert.equal(result.refused, null);
  assert.ok(readFileSync(join(root, 'crlf.gd')).equals(Buffer.from(want, 'utf8')));
});

test('a fix that adds a line to a file with Windows line endings adds it with Windows line endings', () => {
  const lines = ['extends Node', '', 'func _ready():', '\tadd_a_line', '\tpass', ''];
  const crlf = makeProject({ 'a.gd': lines.join('\r\n') });
  applyFixes(crlf, { allowDirty: true });
  assert.equal(read(crlf, 'a.gd'), 'extends Node\r\n\r\nfunc _ready():\r\n\tadded_one()\r\n\tadded_two()\r\n\tpass\r\n', 'no line ends with a bare line feed');
  const lf = makeProject({ 'a.gd': lines.join('\n') });
  applyFixes(lf, { allowDirty: true });
  assert.equal(read(lf, 'a.gd'), 'extends Node\n\nfunc _ready():\n\tadded_one()\n\tadded_two()\n\tpass\n', 'a file with line feeds gets line feeds');
  const mixed = makeProject({ 'a.gd': 'extends Node\n\nfunc _ready():\n\tadd_a_line\n\tpass\n# one odd line\r\n' });
  applyFixes(mixed, { allowDirty: true });
  assert.equal(read(mixed, 'a.gd'), 'extends Node\n\nfunc _ready():\n\tadded_one()\n\tadded_two()\n\tpass\n# one odd line\r\n', 'the line ending most of the file uses wins');
});

test('a file that is read-only is left as it is, and the rest is fixed', { skip: process.platform === 'win32' && 'a read-only file is a different thing on Windows' }, () => {
  const root = makeProject({ 'locked.gd': SLOP, 'open.gd': SLOP });
  chmodSync(join(root, 'locked.gd'), 0o444);
  const result = applyFixes(root, { allowDirty: true });
  assert.equal(read(root, 'locked.gd'), SLOP, 'the read-only file keeps its bytes');
  assert.equal(statSync(join(root, 'locked.gd')).mode & 0o777, 0o444, 'and its mode');
  assert.equal(read(root, 'open.gd'), FIXED);
  assert.deepEqual(result.skipped.filter((s) => s.file === 'locked.gd').map((s) => s.reason), ['it is read-only, so it is left as it is. Make it writable to fix it']);
  assert.deepEqual(result.files.map((f) => f.rel), ['open.gd']);
});

test('fix at the safe tier says which file it skipped because it is read-only, and the closing line does not claim the project is clean', async () => {
  if (process.platform === 'win32') return;
  const root = makeProject({ 'locked.gd': SLOP });
  chmodSync(join(root, 'locked.gd'), 0o444);
  const r = await runCli(['fix', root, '--allow-dirty', '--no-color']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^No safe fixes to make against Godot 4\.3\.$/m);
  assert.match(r.out, /skipped locked\.gd: it is read-only, so it is left as it is\. Make it writable to fix it/);
  assert.equal(read(root, 'locked.gd'), SLOP);
});

test('when a fix leaves no errors in a project that holds a script the parser could not read, the closing line says so, and --json counts it', async () => {
  const torn = 'extends Node\n\nfunc _ready():\n\tvar x = "never closed\n';
  const root = makeProject({ 'a.gd': SLOP, 'torn.gd': torn });
  const dry = JSON.parse((await runCli(['fix', root, '--dry-run', '--json'])).out);
  assert.equal(dry.unreadable, 1, 'a count of 1 beside remaining that does not include it');
  const r = await runCli(['fix', root, '--allow-dirty', '--no-color']);
  assert.equal(r.code, 0, r.err);
  const last = r.out.trimEnd().split('\n').at(-1);
  assert.match(last, /^No errors left in what the scan could read\. 1 script did not read cleanly: torn\.gd:4 \(a string is never closed\)\. It may hold more\. .* check .* has a real Godot load the project, which finds more\.$/);
  assert.doesNotMatch(r.out, /No errors left in the scan\./);
  assert.equal(read(root, 'torn.gd'), torn, 'the torn script is not touched');
});

test('when a check after the write fails, the file goes back byte for byte', () => {
  const root = makeProject({ 'a.gd': SLOP, 'b.gd': SLOP }, { git: true });
  const before = snapshot(root);
  const result = applyFixes(root, { verifyHook: () => ['a.gd'] });
  const after = snapshot(root);
  assert.equal(after['a.gd'], before['a.gd']);
  assert.equal(read(root, 'b.gd'), FIXED);
  assert.deepEqual(result.reverted.map((r) => r.file), ['a.gd']);
  assert.deepEqual(result.files.map((f) => f.rel), ['b.gd']);
});

test('a fix that makes the file parse worse is put back and never reaches the disk', () => {
  const root = makeProject({ 'a.gd': 'extends Node\n\nfunc _ready():\n\tbreak_syntax()\n', 'b.gd': SLOP }, { git: true });
  const before = snapshot(root);
  const result = applyFixes(root, {});
  assert.equal(snapshot(root)['a.gd'], before['a.gd']);
  assert.match(result.reverted[0].reason, /syntax/);
  assert.equal(result.reverted[0].file, 'a.gd');
  assert.equal(read(root, 'b.gd'), FIXED);
});

test('a fix that leaves its own finding in place is put back', () => {
  const root = makeProject({ 'a.gd': 'extends Node\n\nfunc _ready():\n\tstill_here()\n' }, { git: true });
  const before = snapshot(root);
  const result = applyFixes(root, {});
  assert.deepEqual(snapshot(root), before);
  assert.match(result.reverted[0].reason, /Z902 still fires/);
});

test('fixing a base class may reveal more to fix; a second pass takes them', () => {
  const root = makeProject({ 'e.gd': 'extends KinematicBody2D\n\nfunc _ready():\n\tvar t = rand_range(0, 1)\n\tprint(t)\n' }, { git: true });
  const result = applyFixes(root, {});
  assert.equal(result.refused, null);
  assert.ok(result.passes >= 2);
  assert.equal(read(root, 'e.gd'), 'extends CharacterBody2D\n\nfunc _ready():\n\tvar t = randf_range(0, 1)\n\tprint(t)\n');
  assert.equal(result.reverted.length, 0);
});

const cascadeText = (word) => `extends Node\n\nfunc _ready():\n\t${word}_a\n\t${word}_x\n\t${word}_x\n`;

test('a rule that cascades may find more after a pass, if the passes end no worse', () => {
  const root = makeProject({ 'c.gd': cascadeText('z903') }, { git: true });
  const result = applyFixes(root, { only: ['Z903'] });
  assert.equal(result.reverted.length, 0);
  assert.equal(read(root, 'c.gd'), 'extends Node\n\nfunc _ready():\n\tz903_b\n\tz903_y\n\tz903_y\n');
  assert.ok(result.passes >= 2);
});

test('a rule that does not cascade is put back when a pass makes it fire more often', () => {
  const root = makeProject({ 'c.gd': cascadeText('z904') }, { git: true });
  const before = snapshot(root);
  const result = applyFixes(root, { only: ['Z904'] });
  assert.deepEqual(snapshot(root), before);
  assert.match(result.reverted[0].reason, /Z904 fires more often after the fix than before/);
});

test('a rule that cascades is put back when the passes end with more findings than they began with', () => {
  const root = makeProject({ 'c.gd': cascadeText('z905') }, { git: true });
  const before = snapshot(root);
  const result = applyFixes(root, { only: ['Z905'] });
  assert.deepEqual(snapshot(root), before);
  assert.deepEqual(result.files, []);
  assert.match(result.reverted[0].reason, /Z905 fires more often after the fix than before/);
  assert.equal(result.applied.length, 0);
});

test('a file that ends with more findings of a rule it fixed than it began with is put back, in a preview as in the real run', () => {
  const text = 'extends Node\n\nfunc _ready():\n\tz906_a\n\tz907_a\n\tz907_h\n';
  const root = makeProject({ 'c.gd': text, 'ok.gd': SLOP }, { git: true });
  const before = snapshot(root);
  const options = { only: ['Z906', 'Z907', 'V001', 'V002'] };

  const preview = applyFixes(root, { ...options, dryRun: true });
  assert.deepEqual(snapshot(root), before, 'a preview writes nothing');
  assert.deepEqual(preview.files.map((f) => f.rel), ['ok.gd'], 'the preview does not promise the file the real run puts back');
  assert.deepEqual(preview.reverted.map((r) => r.file), ['c.gd']);
  assert.match(preview.reverted[0].reason, /Z907 fires more often after the fix than before/);
  assert.ok(preview.applied.every((a) => a.file === 'ok.gd'), 'and counts only the fixes that would stay');

  const real = applyFixes(root, options);
  assert.equal(real.refused, null);
  assert.equal(read(root, 'c.gd'), text, 'the real run puts it back too');
  assert.deepEqual(real.files.map((f) => f.rel), preview.files.map((f) => f.rel), 'the same files');
  assert.deepEqual(real.applied.map((a) => `${a.file}:${a.id}:${a.line}`), preview.applied.map((a) => `${a.file}:${a.id}:${a.line}`), 'the same fixes');
  assert.deepEqual(real.reverted.map((r) => [r.file, r.reason.replace(/; the original was put back$/, '')]), preview.reverted.map((r) => [r.file, r.reason]), 'for the same reason');
});

test('only the chosen tiers are applied', () => {
  const text = 'extends Node\n\nfunc _ready():\n\tvar l = Label.new()\n\tl.autowrap = true\n';
  const root = makeProject({ 'a.gd': text }, { git: true });
  const auto = applyFixes(root, { dryRun: true });
  assert.equal(auto.files.length, 0);
  const review = applyFixes(root, { dryRun: true, tiers: ['auto', 'review'] });
  assert.equal(review.files.length, 1);
  assert.match(review.files[0].after, /autowrap_mode = TextServer\.AUTOWRAP_WORD/);
});

test('--files limits the fix to the named scripts', () => {
  const root = makeProject({ 'a.gd': SLOP, 'b.gd': SLOP }, { git: true });
  applyFixes(root, { scope: new Set(['a.gd']) });
  assert.equal(read(root, 'a.gd'), FIXED);
  assert.equal(read(root, 'b.gd'), SLOP);
});

test('a project with nothing to fix is left alone', () => {
  const root = makeProject({ 'a.gd': FIXED }, { git: true });
  const before = snapshot(root);
  const result = applyFixes(root, {});
  assert.equal(result.files.length, 0);
  assert.equal(result.refused, null);
  assert.deepEqual(snapshot(root), before);
  assert.ok(!existsSync(join(root, '.unslop')));
  assert.ok(statSync(root).isDirectory());
  assert.ok(sep);
});

test('T012 never drops a parameter that the body still uses, at any tier', async () => {
  const src = 'extends Node\n\nfunc _process(delta, extra):\n\tprint(delta, extra)\n\nfunc _ready(delta):\n\tprint(delta)\n';
  const run = fixFiles({ 'project.godot': projectGodot('4.3'), 'a.gd': src }, { tiers: ['auto', 'review'] });
  assert.equal(run.after['a.gd'], src, 'the script must be left exactly as it was');
  assert.deepEqual(run.leftovers.map((f) => f.id).sort(), ['T012', 'T012']);
});

test('T012 still drops a parameter that nothing uses', async () => {
  const src = 'extends Node\n\nfunc _process(delta, extra):\n\tprint(delta)\n\nfunc _ready(delta):\n\tpass\n';
  const run = fixFiles({ 'project.godot': projectGodot('4.3'), 'a.gd': src }, { tiers: ['auto'] });
  assert.equal(run.after['a.gd'], 'extends Node\n\nfunc _process(delta: float):\n\tprint(delta)\n\nfunc _ready():\n\tpass\n');
});
