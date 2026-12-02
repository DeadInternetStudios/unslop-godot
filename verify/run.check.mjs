// What a run of `fix` promises about the files in a project, checked on a project that holds every kind of file `fix` must treat with care.
//
//   node verify/run.check.mjs [--json]
//
// The code under test is applyFixes in skills/unslop-godot/scripts/lib/fix/ and the backup it takes, with the real scanner and rules, on a
// copy of a project in the temp folder. The model plays one case at a time on a fresh copy: a plain run, a dry run, a run with no way to
// undo, a run with a backup first, with a backup that is already there, with one that is out of date and with one that is out of date and a
// new one beside it, a file that changes between the scan and the write, a check after the write that fails for one file and for all, a
// write that fails half way, a fix that breaks the syntax, a fix that leaves its finding in place, rules that cascade (one that ends no
// worse, one that ends level, two that end worse, one that is stopped before it ends), a chain of fixes longer than the passes, fixes that
// uncover findings of another rule, fixes in files no fix may write, the chosen tiers, the chosen files, nothing to fix, a folder of loose
// files, and a file with a byte order mark and Windows line endings. It then judges every file of the folder, and what the report said,
// against what the case must leave.
//
// The six kinds of property, and where each one is below.
//   state          { ran, outcome }: which case was played, and what the folder and the report held afterwards.
//   transitions    play(name) plays one case.
//   preconditions  a file under addons/, a .uid or .import file, project.godot and a file that is not plain text are never written, and
//                  without a clean git tree, a backup or --allow-dirty nothing is written.
//   postconditions play(name) records the case it played.
//   invariants     the invariants[] list below.
//   liveness       every state that has not played a case reaches one that has.

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { projectGodot } from '../tests/harness.mjs';
import { applyFixes } from '../skills/unslop-godot/scripts/lib/fix/apply.mjs';
import { createBackup, restoreBackup } from '../skills/unslop-godot/scripts/lib/fix/backup.mjs';
import { defineRule } from '../skills/unslop-godot/scripts/lib/rules/registry.mjs';

const num = (value, fallback) => (value === undefined ? fallback : Number(value));
const MAX_STATES = num(process.env.MAX_STATES, 200000);
const MAX_DEPTH = num(process.env.MAX_DEPTH, Infinity);

// Rules that exist only here, to make the fixer face fixes that do harm or that lead to more fixes. Z901 breaks the syntax and Z902 leaves its
// finding in place. For the cascading ones `<id>_a` becomes `<id>_b`, and while no `<id>_a` is left every `<id>_x` is a finding, with a fix
// to `<id>_y` when `fixX` is set. Z906 is a chain: `z906_<n>` is fixed only when no lower number is left, so each pass makes the next fix
// possible. Z907 fixes `z907_a` to `z907_b`, and Z908 reports `z907_b`, a finding the fix uncovers. Z909 asks for a fix in project.godot and
// one in a script under addons/, where no fix may be made, in a project that has a z909_on.gd.
const TEST_RULE = { family: 'Z', severity: 'error', confidence: 'high', tier: 'auto', summary: 'test only' };
const rename = (n, text) => ({ tier: 'auto', edits: [{ s: n.s, e: n.e, text }] });
defineRule({
  ...TEST_RULE, id: 'Z901', title: 'test: a fix that breaks the syntax',
  check(ctx, rule) {
    for (const n of ctx.nodes('Name')) {
      if (n.name === 'break_syntax') ctx.report(rule, { node: n, message: 'test', fix: rename(n, 'break_syntax (((') });
    }
  },
});
defineRule({
  ...TEST_RULE, id: 'Z902', title: 'test: a fix that leaves the finding in place',
  check(ctx, rule) {
    for (const n of ctx.nodes('Name')) {
      if (n.name === 'still_here') ctx.report(rule, { node: n, message: 'test', fix: rename(n, 'still_here') });
    }
  },
});
// Z910 and Z911 report one finding over `wide_a, wide_b` and offer a fix that changes nothing in only the first name, or only the second:
// the finding is wider than the fix on its right, or on its left, and still fires after it.
for (const [id, side] of [['Z910', 'first'], ['Z911', 'second']]) {
  defineRule({
    ...TEST_RULE, id, title: `test: a fix that leaves a finding wider than itself, with the fix on the ${side} name`,
    check(ctx, rule) {
      const names = ctx.nodes('Name');
      const a = names.find((n) => n.name === 'wide_a');
      const b = names.find((n) => n.name === 'wide_b');
      if (a && b) ctx.report(rule, { s: a.s, e: b.e, message: 'test', fix: rename(side === 'first' ? a : b, side === 'first' ? 'wide_a' : 'wide_b') });
    },
  });
}
function cascadeRule(id, { cascades, fixX }) {
  const word = id.toLowerCase();
  defineRule({
    ...TEST_RULE, id, title: 'test: a fix that uncovers findings below it', cascades,
    check(ctx, rule) {
      const names = ctx.nodes('Name');
      const hasA = names.some((n) => n.name === `${word}_a`);
      for (const n of names) {
        if (n.name === `${word}_a`) ctx.report(rule, { node: n, message: 'test', fix: rename(n, `${word}_b`) });
        else if (n.name === `${word}_x` && !hasA) ctx.report(rule, { node: n, message: 'test', fix: fixX ? rename(n, `${word}_y`) : undefined });
      }
    },
  });
}
cascadeRule('Z903', { cascades: true, fixX: true });
cascadeRule('Z904', { cascades: false, fixX: true });
cascadeRule('Z905', { cascades: true, fixX: false });
cascadeRule('Z914', { cascades: true, fixX: false });
defineRule({
  ...TEST_RULE, id: 'Z906', title: 'test: a chain of fixes, each possible only after the one before',
  check(ctx, rule) {
    const next = ctx.nodes('Name').filter((n) => /^z906_\d$/.test(n.name)).sort((a, b) => a.name.localeCompare(b.name))[0];
    if (next) ctx.report(rule, { node: next, message: 'test', fix: rename(next, `${next.name}_done`) });
  },
});
defineRule({
  ...TEST_RULE, id: 'Z907', title: 'test: a fix that uncovers a finding of another rule',
  check(ctx, rule) {
    for (const n of ctx.nodes('Name')) if (n.name === 'z907_a') ctx.report(rule, { node: n, message: 'test', fix: rename(n, 'z907_b') });
  },
});
defineRule({
  ...TEST_RULE, id: 'Z908', title: 'test: a finding with no fix, which a fix uncovers',
  check(ctx, rule) {
    for (const n of ctx.nodes('Name')) if (n.name === 'z907_b') ctx.report(rule, { node: n, message: 'test' });
  },
});
defineRule({
  ...TEST_RULE, id: 'Z909', title: 'test: a fix in a file no fix may write',
  checkProject(scan, rule) {
    if (!scan.project.scripts.has('res://z909_on.gd')) return;
    for (const file of [scan.project.configFile, scan.project.scripts.get('res://addons/tool/old.gd')]) {
      scan.context(file).report(rule, { s: 0, e: 4, message: 'test', fix: { tier: 'auto', edits: [{ s: 0, e: 4, text: 'zzzz' }] } });
    }
  },
});

// ---- The project. ----
const SLOP = 'extends KinematicBody2D\n\nexport var hp = 3\n\nfunc _ready():\n\tprint(hp)\n';
const FIXED = 'extends CharacterBody2D\n\n@export var hp = 3\n\nfunc _ready():\n\tprint(hp)\n';
const HARMFUL = 'extends Node\n\nfunc _ready():\n\tbreak_syntax\n';
const STILL = 'extends Node\n\nfunc _ready():\n\tstill_here()\n';
const WIDE = 'extends Node\n\nfunc _ready():\n\tprint(wide_a, wide_b)\n';
const body = (...lines) => `extends Node\n\nfunc _ready():\n${lines.map((l) => `\t${l}\n`).join('')}`;
const CASCADED = body('z903_b', 'z903_y', 'z903_y');
const LEVEL = body('z914_a', 'z914_x');
const LEVEL_FIXED = body('z914_b', 'z914_x');
const CHAIN = body(...[1, 2, 3, 4, 5, 6].map((n) => `z906_${n}`));
const CHAIN_FIVE = body(...[1, 2, 3, 4, 5].map((n) => `z906_${n}_done`), 'z906_6');
const CHAIN_SIX = body(...[1, 2, 3, 4, 5, 6].map((n) => `z906_${n}_done`));
const UNCOVER = body('z907_a');
const UNCOVER_FIXED = body('z907_b');
const REVIEW = 'extends Node\n\nfunc _ready():\n\tvar l = Label.new()\n\tl.autowrap = true\n';
const REVIEWED = 'extends Node\n\nfunc _ready():\n\tvar l = Label.new()\n\tl.autowrap_mode = TextServer.AUTOWRAP_WORD\n';
const WINDOWS = '\uFEFFextends KinematicBody2D\r\n\r\nexport var hp = 3   \r\n\r\n\tfunc_with_tab_indented_comment_ok = 1\r\nfunc _ready():\r\n\tprint(hp)\r\n';
const WINDOWS_FIXED = WINDOWS.replace('KinematicBody2D', 'CharacterBody2D').replace('export var', '@export var');
const EDITED = `${SLOP}# edited between the scan and the write\n`;
const EDITED_FIXED = `${FIXED}# edited between the scan and the write\n`;
const LATIN1 = Buffer.concat([Buffer.from('extends KinematicBody2D\n# '), Buffer.from([0xe9, 0xe8]), Buffer.from('\n')]);
const SKIP_ME = '[skip]\nme=1\n';
// Fixable files, and files that look fixable and must never be written: somebody else's code, the engine's own files, a file that is not UTF-8.
// The folders a backup leaves out each hold a .cfg file, which a backup takes anywhere else.
const FIXABLE = ['a.gd', 'b.gd', 'locked/c.gd'];
const WORLD = {
  'project.godot': projectGodot('4.3'),
  'a.gd': SLOP,
  'b.gd': SLOP,
  'locked/c.gd': SLOP,
  'addons/tool/old.gd': SLOP,
  'old.gd.uid': 'uid://abc\n',
  'icon.png.import': '[remap]\nimporter="texture"\n',
  'latin.gd': LATIN1,
  'clean.gd': 'extends Node\n',
  'notes/readme.txt': 'keep me\n',
  'scenes/main.tscn': '[gd_scene format=3]\n\n[node name="Main" type="Node"]\n',
  'data/item.tres': '[gd_resource type="Resource" format=3]\n\n[resource]\n',
  'shaders/fx.gdshader': 'shader_type canvas_item;\n\nvoid fragment() {\n\tCOLOR = vec4(1.0);\n}\n',
  'shaders/inc.gdshaderinc': 'float one() {\n\treturn 1.0;\n}\n',
  'ext/lib.gdextension': '[configuration]\nentry_symbol = "lib_init"\ncompatibility_minimum = "4.3"\n',
  'settings.cfg': '[section]\nkey=1\n',
  ...Object.fromEntries(['.git', '.godot', '.import', 'node_modules', '.mono', '.vs', '.idea', '.vscode'].map((dir) => [`${dir}/skip.cfg`, SKIP_ME])),
};
// A folder of loose files: no project.godot, a script that can be fixed in a folder, one that is clean, and a note.
const LOOSE = { 'a.gd': SLOP, 'other/b.gd': SLOP, 'clean.gd': 'extends Node\n', 'notes.txt': 'keep me\n' };
// What a backup of the project holds: every script, scene, resource, shader and config file, project.godot too, and nothing from the folders it leaves out.
const BACKED_UP = ['a.gd', 'b.gd', 'clean.gd', 'data/item.tres', 'ext/lib.gdextension', 'latin.gd', 'locked/c.gd', 'project.godot', 'scenes/main.tscn', 'settings.cfg', 'shaders/fx.gdshader', 'shaders/inc.gdshaderinc'];
const asBuffer = (data) => (Buffer.isBuffer(data) ? data : Buffer.from(data));
const b64 = (data) => asBuffer(data).toString('base64');
const START = Object.fromEntries(Object.entries(WORLD).map(([rel, data]) => [rel, b64(data)]));
const NEWER = 'extends Node\n# a file made after the backup\n';

// What each case must leave. `fixed` maps each file the run fixes to the text it must hold. Every other file is what it was.
//   becomes    a file that is not what it was when the case began, though no fix wrote it
//   listed     the files the report lists at the end: the fixed ones, unless the run was stopped, or only planned
//   atWrite    the files handed to the disk when the run reached the write: the fixed ones, and null when it never got there
//   via        how the run was allowed to write
//   reverted   file -> { ids: the rules whose fixes went back, says: what the reason must say }
//   skipped    the findings the run left alone, as file|rule, "-" for a file that is not plain text
//   uncovered  the findings the fixes uncovered, as file|rule
//   passes     how many passes the run took
//   again      true: a second run changes nothing; an object: a second run makes these fixes
//   backup     the backup the run used must hold the files named, and restoring it must give the project back
const FIX_ALL = Object.fromEntries(FIXABLE.map((rel) => [rel, FIXED]));
const fixedAs = (...rels) => Object.fromEntries(rels.map((rel) => [rel, FIXED]));
const NOT_TEXT = ['latin.gd|-'];
const CASES = [
  { name: 'plain', options: { allowDirty: true }, fixed: FIX_ALL, refused: null, via: 'allow-dirty', skipped: NOT_TEXT, again: true },
  { name: 'dry-run', options: { allowDirty: true, dryRun: true }, fixed: {}, listed: FIXABLE, atWrite: null, refused: null, via: null, skipped: NOT_TEXT },
  { name: 'no-way-back', options: {}, fixed: {}, listed: FIXABLE, refused: 'no-git', via: null, skipped: NOT_TEXT, noBackupToRestore: true },
  { name: 'backup-first', options: { backupFirst: true }, fixed: FIX_ALL, refused: null, via: 'backup', created: true, backup: BACKED_UP, restores: FIXABLE, skipped: NOT_TEXT, again: true },
  { name: 'an-earlier-backup-is-the-way-back', backupBefore: true, options: {}, fixed: FIX_ALL, refused: null, via: 'backup', created: false, backup: BACKED_UP, restores: FIXABLE, skipped: NOT_TEXT },
  { name: 'a-backup-that-is-out-of-date-is-no-way-back', backupBefore: true, editAfterBackup: { 'a.gd': EDITED }, options: {}, fixed: {}, listed: FIXABLE, refused: 'no-git', via: null, skipped: NOT_TEXT },
  {
    name: 'a-backup-that-is-out-of-date-and-a-new-one', backupBefore: true, editAfterBackup: { 'a.gd': EDITED }, options: { backupFirst: true }, fixed: { ...FIX_ALL, 'a.gd': EDITED_FIXED },
    refused: null, via: 'backup', created: true, backup: BACKED_UP, restores: FIXABLE, skipped: NOT_TEXT,
  },
  { name: 'a-file-deleted-between-scan-and-write', options: { allowDirty: true }, remove: 'b.gd', removes: ['b.gd'], fixed: {}, listed: FIXABLE, atWrite: FIXABLE, refused: 'changed', via: 'allow-dirty', skipped: NOT_TEXT },
  { name: 'changed-between-scan-and-write', options: { allowDirty: true }, edit: 'b.gd', fixed: {}, becomes: { 'b.gd': b64(EDITED) }, listed: FIXABLE, atWrite: FIXABLE, refused: 'changed', via: 'allow-dirty', skipped: NOT_TEXT },
  {
    name: 'check-after-write-fails-for-one', options: { allowDirty: true, verifyHook: () => ['a.gd'] }, fixed: fixedAs('b.gd', 'locked/c.gd'), atWrite: FIXABLE,
    reverted: { 'a.gd': { ids: null, says: /check run after the write failed.*original was put back/ } }, refused: null, via: 'allow-dirty', skipped: NOT_TEXT,
  },
  {
    name: 'check-after-write-fails-for-all', options: { allowDirty: true, verifyHook: ({ files }) => files }, fixed: {}, atWrite: FIXABLE,
    reverted: Object.fromEntries(FIXABLE.map((rel) => [rel, { ids: null, says: /check run after the write failed.*original was put back/ }])), refused: null, via: 'allow-dirty', skipped: NOT_TEXT,
  },
  { name: 'write-fails-half-way', options: { allowDirty: true }, lock: 'locked', fixed: {}, listed: [], atWrite: FIXABLE, refused: 'write-failed', via: 'allow-dirty', skipped: NOT_TEXT },
  {
    name: 'a-fix-that-breaks-the-syntax', options: { allowDirty: true }, extra: { 'harm.gd': HARMFUL }, fixed: FIX_ALL, reverted: { 'harm.gd': { ids: ['Z901'], says: /more syntax errors/ } },
    refused: null, via: 'allow-dirty', skipped: NOT_TEXT, again: true,
  },
  {
    name: 'a-fix-that-leaves-its-finding', options: { allowDirty: true, only: ['Z902'] }, extra: { 'still.gd': STILL }, fixed: {}, reverted: { 'still.gd': { ids: ['Z902'], says: /still fires/ } },
    refused: null, via: null, skipped: [],
  },
  {
    name: 'a-fix-that-leaves-a-finding-wider-than-itself-to-its-right', options: { allowDirty: true, only: ['Z910'] }, extra: { 'wide.gd': WIDE }, fixed: {}, reverted: { 'wide.gd': { ids: ['Z910'], says: /still fires/ } },
    refused: null, via: null, skipped: [],
  },
  {
    name: 'a-fix-that-leaves-a-finding-wider-than-itself-to-its-left', options: { allowDirty: true, only: ['Z911'] }, extra: { 'wide.gd': WIDE }, fixed: {}, reverted: { 'wide.gd': { ids: ['Z911'], says: /still fires/ } },
    refused: null, via: null, skipped: [],
  },
  { name: 'a-cascade-that-ends-no-worse', options: { allowDirty: true, only: ['Z903'] }, extra: { 'c.gd': body('z903_a', 'z903_x', 'z903_x') }, fixed: { 'c.gd': CASCADED }, refused: null, via: 'allow-dirty', skipped: [], passes: 2, again: true },
  {
    name: 'a-rule-that-fires-more-often-after-its-fix', options: { allowDirty: true, only: ['Z904'] }, extra: { 'c.gd': body('z904_a', 'z904_x', 'z904_x') }, fixed: {},
    reverted: { 'c.gd': { ids: ['Z904'], says: /fires more often/ } }, refused: null, via: null, skipped: [],
  },
  {
    name: 'a-cascade-that-ends-worse', options: { allowDirty: true, only: ['Z905'] }, extra: { 'c.gd': body('z905_a', 'z905_x', 'z905_x') }, fixed: {},
    reverted: { 'c.gd': { ids: ['Z905'], says: /fires more often/ } }, refused: null, via: null, skipped: [],
  },
  { name: 'a-cascade-that-ends-level', options: { allowDirty: true, only: ['Z914'] }, extra: { 'c.gd': LEVEL }, fixed: { 'c.gd': LEVEL_FIXED }, refused: null, via: 'allow-dirty', skipped: [], again: true },
  {
    name: 'a-cascade-stopped-before-it-ends', options: { allowDirty: true, only: ['Z903'], maxPasses: 1 }, extra: { 'c.gd': body('z903_a', 'z903_x', 'z903_x') }, fixed: {},
    reverted: { 'c.gd': { ids: ['Z903'], says: /fires more often/ } }, refused: null, via: null, skipped: [], passes: 1,
  },
  { name: 'a-chain-longer-than-the-passes', options: { allowDirty: true, only: ['Z906'] }, extra: { 'c.gd': CHAIN }, fixed: { 'c.gd': CHAIN_FIVE }, refused: null, via: 'allow-dirty', skipped: [], passes: 5, again: { 'c.gd': CHAIN_SIX } },
  {
    name: 'a-fix-that-uncovers-a-finding', options: { allowDirty: true, only: ['Z907', 'Z908'] }, extra: { 'c.gd': UNCOVER }, fixed: { 'c.gd': UNCOVER_FIXED }, uncovered: ['c.gd|Z908'],
    refused: null, via: 'allow-dirty', skipped: [], passes: 1, again: true,
  },
  {
    name: 'a-fix-that-uncovers-one-more-of-a-kind', options: { allowDirty: true, only: ['Z907', 'Z908'] }, extra: { 'c.gd': body('z907_b', 'z907_a') }, fixed: { 'c.gd': body('z907_b', 'z907_b') },
    uncovered: ['c.gd|Z908'], refused: null, via: 'allow-dirty', skipped: [], passes: 1, again: true,
  },
  {
    name: 'a-fix-in-a-file-no-fix-may-write', options: { allowDirty: true, only: ['Z903', 'Z909'] }, extra: { 'c.gd': body('z903_a', 'z903_x', 'z903_x'), 'z909_on.gd': 'extends Node\n' }, fixed: { 'c.gd': CASCADED },
    refused: null, via: 'allow-dirty', skipped: ['addons/tool/old.gd|Z909', 'project.godot|Z909'], passes: 2, again: true,
  },
  { name: 'only-the-chosen-tier', options: { allowDirty: true }, extra: { 'review.gd': REVIEW }, fixed: FIX_ALL, refused: null, via: 'allow-dirty', skipped: NOT_TEXT },
  { name: 'the-review-tier-too', options: { allowDirty: true, tiers: ['auto', 'review'] }, extra: { 'review.gd': REVIEW }, fixed: { ...FIX_ALL, 'review.gd': REVIEWED }, refused: null, via: 'allow-dirty', skipped: NOT_TEXT, again: true },
  { name: 'only-the-named-files', options: { allowDirty: true, scope: new Set(['a.gd']) }, fixed: fixedAs('a.gd'), refused: null, via: 'allow-dirty', skipped: NOT_TEXT },
  { name: 'nothing-to-fix', options: { scope: new Set(['clean.gd']) }, fixed: {}, atWrite: null, refused: null, via: null, skipped: NOT_TEXT, passes: 0 },
  { name: 'windows-line-endings-and-a-byte-order-mark', options: { allowDirty: true }, extra: { 'windows.gd': WINDOWS }, fixed: { ...FIX_ALL, 'windows.gd': WINDOWS_FIXED }, refused: null, via: 'allow-dirty', skipped: NOT_TEXT },
  {
    name: 'a-folder-of-loose-files', world: LOOSE, options: { backupFirst: true, open: { loose: true } }, fixed: { 'a.gd': FIXED, 'other/b.gd': FIXED },
    refused: null, via: 'backup', created: true, backup: ['a.gd', 'other/b.gd'], restores: ['a.gd', 'other/b.gd'], skipped: [],
  },
];

// ---- Playing a case. ----
function treeOf(root) {
  const out = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const abs = join(dir, name);
      if (statSync(abs).isDirectory()) walk(abs);
      else out[relative(root, abs).split(sep).join('/')] = b64(readFileSync(abs));
    }
  };
  walk(root);
  return out;
}
const withoutBookkeeping = (tree) => Object.fromEntries(Object.entries(tree).filter(([rel]) => !rel.startsWith('.unslop/')));
const unique = (list) => [...new Set(list)].sort();

function play(kase) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-verify-run-'));
  try {
    for (const [rel, data] of Object.entries({ ...(kase.world ?? WORLD), ...(kase.extra ?? {}) })) {
      const abs = join(root, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, data);
    }
    const earlier = kase.backupBefore ? createBackup(root).stamp : null;
    for (const [rel, text] of Object.entries(kase.editAfterBackup ?? {})) writeFileSync(join(root, rel), text);
    const start = withoutBookkeeping(treeOf(root));
    if (kase.lock) chmodSync(join(root, kase.lock), 0o555);
    let atWrite = null;
    const beforeWrite = (report) => {
      atWrite = report.files.map((f) => f.rel).sort();
      if (kase.edit) writeFileSync(join(root, kase.edit), EDITED);
      if (kase.remove) rmSync(join(root, kase.remove));
    };
    const first = applyFixes(root, { ...kase.options, beforeWrite });
    if (kase.lock) chmodSync(join(root, kase.lock), 0o755);
    const middle = treeOf(root);
    const outcome = {
      name: kase.name,
      refused: first.refused?.code ?? null,
      passes: first.passes,
      via: first.safety?.via ?? null,
      created: Boolean(first.safety?.created),
      earlier: earlier !== null && first.safety?.backup === earlier,
      atWrite,
      listed: first.files.map((f) => f.rel).sort(),
      applied: unique(first.applied.map((a) => a.file)),
      skipped: first.skipped.map((s) => `${s.file}|${s.id ?? '-'}`).sort(),
      uncovered: first.uncovered.map((f) => `${f.file}|${f.id}`).sort(),
      reverted: Object.fromEntries(first.reverted.map((r) => [r.file, { ids: r.ids, reason: r.reason }])),
      start,
      tree: withoutBookkeeping(middle),
      left: Object.keys(middle).filter((rel) => /unslop-tmp|(^|\/)override\.cfg$/.test(rel)),
    };
    if (kase.again) {
      const second = applyFixes(root, { ...kase.options, allowDirty: true });
      outcome.secondPlanned = second.files.map((f) => f.rel);
      outcome.secondTree = withoutBookkeeping(treeOf(root));
    }
    if (kase.noBackupToRestore) {
      try { restoreBackup(root); outcome.noBackup = 'restored something'; } catch (err) { outcome.noBackup = err.message; }
    }
    if (kase.backup) {
      const stamp = first.safety?.backup;
      const manifest = stamp ? JSON.parse(readFileSync(join(root, '.unslop', 'backups', stamp, 'manifest.json'), 'utf8')) : { files: {} };
      const saved = (rel) => { try { return b64(readFileSync(join(root, '.unslop', 'backups', stamp, 'files', rel))); } catch { return null; } };
      outcome.backupFiles = Object.keys(manifest.files).sort();
      outcome.backupHolds = Boolean(stamp) && outcome.backupFiles.every((rel) => saved(rel) === start[rel]);
      // The way back: a file deleted since comes back, a file made since stays, and the newest backup is the one it uses.
      writeFileSync(join(root, 'newer.gd'), NEWER);
      rmSync(join(root, 'b.gd'), { force: true });
      rmSync(join(root, 'other'), { recursive: true, force: true });
      const back = stamp ? restoreBackup(root) : { restored: [] };
      outcome.restoredFiles = [...back.restored].sort();
      outcome.restored = withoutBookkeeping(treeOf(root));
    }
    return outcome;
  } finally {
    try { chmodSync(join(root, 'locked'), 0o755); } catch { /* there is no such folder in this case */ }
    rmSync(root, { recursive: true, force: true });
  }
}

const byName = (name) => CASES.find((c) => c.name === name);
// The folder a case must leave: every file as it was, the fixed ones as the text the case says.
function expectedTree(kase, outcome) {
  const tree = { ...outcome.start, ...(kase.becomes ?? {}) };
  for (const rel of kase.removes ?? []) delete tree[rel];
  for (const [rel, text] of Object.entries(kase.fixed)) tree[rel] = b64(text);
  return tree;
}
const KEPT = [
  'addons/tool/old.gd', 'old.gd.uid', 'icon.png.import', 'project.godot', 'latin.gd', 'clean.gd', 'notes/readme.txt', 'scenes/main.tscn', 'data/item.tres',
  'shaders/fx.gdshader', 'shaders/inc.gdshaderinc', 'ext/lib.gdextension', 'settings.cfg', ...Object.keys(WORLD).filter((rel) => rel.endsWith('/skip.cfg')),
];
const listedOf = (kase) => [...(kase.listed ?? Object.keys(kase.fixed))].sort();
const atWriteOf = (kase) => {
  if (kase.atWrite !== undefined) return kase.atWrite === null ? null : [...kase.atWrite].sort();
  return Object.keys(kase.fixed).length ? Object.keys(kase.fixed).sort() : null;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameTree = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((rel) => a[rel] !== b[rel]).sort();

// ---- The model. ----
const model = {
  name: `a run of fix, ${CASES.length} cases on a project of ${Object.keys(WORLD).length} files`,
  assumptions: [
    `${CASES.length} cases on one project of ${Object.keys(WORLD).length} files: three that can be fixed (one in a folder that can be made read-only), somebody else's code under addons/, a .uid and an .import file, project.godot, a file that is not UTF-8, a clean file, a note, a scene, a resource, two shaders, a gdextension, a cfg file, and a cfg file in each folder a backup leaves out. Some cases add a file: ones a rule that is only here breaks, leaves in place, cascades from or chains on, one for the review tier, one with a byte order mark and Windows line endings. One case is a folder of four loose files`,
    'the project is a copy in the temp folder, outside git, so the clean-tree rail is asked about in the unit tests with a real repository, and this model asks about the backup and --allow-dirty rails',
    'a check after the write that fails, and a change between the scan and the write, are made by the two hooks the fixer offers for that. A write that fails is made by a folder with no write permission, so this model does not run as a user who may write anywhere',
    'the rules that exist only here are added to the rules the tool ships, and the cases that use them run only those rules, so the shipped ones play no part in them',
    'the backup is judged where a run uses one: what it holds, that it is the way back, and that restoring it brings back a file deleted since and leaves a file made since',
    'one run at a time, with no other program writing to the project',
  ],
  refuses: 'throw',
  init: () => ({ ran: null, outcome: null }),
  terminal: (s) => s.outcome !== null,
  actions: [
    {
      name: 'play',
      params: () => CASES.map((c) => c.name),
      pre: (s, name) => s.outcome === null && CASES.some((c) => c.name === name),
      refuses: false,
      pinned: 'the cases are played one by one, and the invariants judge every file each case left',
      apply: (s, name) => ({ ran: name, outcome: play(byName(name)) }),
      post: [
        (before, after, name) => (after.ran === name && after.outcome.name === name) || 'play must say which case it played',
      ],
    },
  ],
  invariants: [
    {
      name: 'files-that-must-not-be-written-never-change',
      holds: (s) => {
        if (!s.outcome) return true;
        const bad = KEPT.find((rel) => rel in s.outcome.start && s.outcome.tree[rel] !== s.outcome.start[rel]);
        return bad === undefined || `${s.outcome.name}: ${bad} changed, and it is somebody else's, the engine's, not text, or not a script`;
      },
    },
    {
      name: 'no-byte-outside-a-fix-changes',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        const outside = diff(s.outcome.tree, expectedTree(kase, s.outcome)).filter((rel) => !(rel in kase.fixed));
        return outside.length === 0 || `${s.outcome.name}: ${outside.join(', ')} is not what it was, and no fix was made there`;
      },
    },
    {
      name: 'a-fix-gives-the-text-it-promised',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        const wrong = Object.keys(kase.fixed).filter((rel) => s.outcome.tree[rel] !== b64(kase.fixed[rel]));
        return wrong.length === 0 || `${s.outcome.name}: ${wrong.join(', ')} did not come out as the fixed text`;
      },
    },
    {
      name: 'a-refusal-says-why-and-writes-nothing',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        if (s.outcome.refused !== kase.refused) return `${s.outcome.name}: the run was refused with ${s.outcome.refused}, and it must be refused with ${kase.refused}`;
        if (kase.refused && diff(s.outcome.tree, expectedTree(kase, s.outcome)).length) return `${s.outcome.name}: the run was refused and the folder still changed in ${diff(s.outcome.tree, expectedTree(kase, s.outcome)).join(', ')}`;
        return true;
      },
    },
    {
      name: 'a-run-writes-only-with-a-way-back',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        if (s.outcome.via !== kase.via) return `${s.outcome.name}: the run was let write because of ${JSON.stringify(s.outcome.via)}, and it must be ${JSON.stringify(kase.via)}`;
        if (s.outcome.created !== (kase.created ?? false)) return `${s.outcome.name}: the run ${s.outcome.created ? 'made' : 'did not make'} a backup, and it must ${kase.created ? '' : 'not '}make one`;
        if (kase.backupBefore && kase.via === 'backup' && s.outcome.earlier === Boolean(kase.created)) return `${s.outcome.name}: the run ${s.outcome.earlier ? 'used' : 'did not use'} the backup that was already there, and it must ${kase.created ? 'not ' : ''}use it`;
        return true;
      },
    },
    {
      name: 'a-fix-that-does-harm-never-reaches-the-disk',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        const want = atWriteOf(kase);
        return same(s.outcome.atWrite, want) || `${s.outcome.name}: the run handed ${JSON.stringify(s.outcome.atWrite)} to the disk, and it must hand ${JSON.stringify(want)}`;
      },
    },
    {
      name: 'a-file-that-fails-its-check-is-put-back-byte-for-byte',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        const want = kase.reverted ?? {};
        if (!same(Object.keys(s.outcome.reverted).sort(), Object.keys(want).sort())) return `${s.outcome.name}: the run put back ${JSON.stringify(Object.keys(s.outcome.reverted).sort())}, and it must put back ${JSON.stringify(Object.keys(want).sort())}`;
        for (const [rel, { ids, says }] of Object.entries(want)) {
          const got = s.outcome.reverted[rel];
          if (s.outcome.tree[rel] !== s.outcome.start[rel]) return `${s.outcome.name}: ${rel} was put back, and it is not the bytes it had`;
          if (ids && !same(got.ids, ids)) return `${s.outcome.name}: ${rel} was put back for ${JSON.stringify(got.ids)}, and the rules whose fixes did harm are ${JSON.stringify(ids)}`;
          if (!ids && !got.ids.length) return `${s.outcome.name}: ${rel} was put back and the report names no rule`;
          if (!says.test(got.reason)) return `${s.outcome.name}: ${rel} was put back with the reason "${got.reason}", which does not say why`;
        }
        return true;
      },
    },
    {
      name: 'the-report-lists-the-files-the-run-fixed',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        const want = listedOf(kase);
        if (!same(s.outcome.listed, want)) return `${s.outcome.name}: the report lists ${JSON.stringify(s.outcome.listed)}, and it must list ${JSON.stringify(want)}`;
        if (!same(s.outcome.applied, want)) return `${s.outcome.name}: the report says fixes were applied in ${JSON.stringify(s.outcome.applied)}, and they were in ${JSON.stringify(want)}`;
        return true;
      },
    },
    {
      name: 'the-report-says-what-it-skipped-and-uncovered',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        if (!same(s.outcome.skipped, [...kase.skipped].sort())) return `${s.outcome.name}: the report says it skipped ${JSON.stringify(s.outcome.skipped)}, and it must say ${JSON.stringify([...kase.skipped].sort())}`;
        const uncovered = [...(kase.uncovered ?? [])].sort();
        return same(s.outcome.uncovered, uncovered) || `${s.outcome.name}: the report says the fixes uncovered ${JSON.stringify(s.outcome.uncovered)}, and they uncovered ${JSON.stringify(uncovered)}`;
      },
    },
    {
      name: 'a-run-takes-at-most-the-passes-it-was-given',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        const most = kase.options.maxPasses ?? 5;
        if (s.outcome.passes > most) return `${s.outcome.name}: the run took ${s.outcome.passes} passes, and it may take ${most}`;
        if (kase.passes !== undefined && s.outcome.passes !== kase.passes) return `${s.outcome.name}: the run took ${s.outcome.passes} passes, and this case takes ${kase.passes}`;
        return true;
      },
    },
    {
      name: 'a-dry-run-writes-nothing-and-says-what-it-would-do',
      holds: (s) => {
        if (!s.outcome || !byName(s.ran).options.dryRun) return true;
        return sameTree(s.outcome.tree, s.outcome.start) || `${s.outcome.name}: a dry run changed ${diff(s.outcome.tree, s.outcome.start).join(', ')}`;
      },
    },
    {
      name: 'a-second-run-changes-nothing-more-than-the-passes-left',
      holds: (s) => {
        const kase = s.outcome && byName(s.ran);
        if (!kase || !kase.again) return true;
        if (kase.again === true) {
          return (s.outcome.secondPlanned.length === 0 && sameTree(s.outcome.secondTree, s.outcome.tree)) || `${s.outcome.name}: a second run changed ${diff(s.outcome.secondTree, s.outcome.tree).join(', ') || JSON.stringify(s.outcome.secondPlanned)}`;
        }
        const want = { ...s.outcome.tree, ...Object.fromEntries(Object.entries(kase.again).map(([rel, text]) => [rel, b64(text)])) };
        return sameTree(s.outcome.secondTree, want) || `${s.outcome.name}: a second run left ${diff(s.outcome.secondTree, want).join(', ')} other than the fix the passes left`;
      },
    },
    {
      name: 'a-backup-holds-the-bytes-it-replaced',
      holds: (s) => {
        const kase = s.outcome && byName(s.ran);
        if (kase?.noBackupToRestore && !/no backup to restore/.test(s.outcome.noBackup)) return `${s.outcome.name}: a restore with no backup to restore must say so, and it said "${s.outcome.noBackup}"`;
        if (!kase || !kase.backup) return true;
        if (!same(s.outcome.backupFiles, [...kase.backup].sort())) return `${s.outcome.name}: the backup holds ${JSON.stringify(s.outcome.backupFiles)}, and it must hold ${JSON.stringify([...kase.backup].sort())}`;
        if (!s.outcome.backupHolds) return `${s.outcome.name}: the backup does not hold the exact bytes of every file it lists`;
        if (!same(s.outcome.restoredFiles, [...kase.restores].sort())) return `${s.outcome.name}: a restore put back ${JSON.stringify(s.outcome.restoredFiles)}, and it must put back ${JSON.stringify([...kase.restores].sort())}`;
        const want = { ...s.outcome.start, 'newer.gd': b64(NEWER) };
        return sameTree(s.outcome.restored, want) || `${s.outcome.name}: after a restore, ${diff(s.outcome.restored, want).join(', ')} is not what it was`;
      },
    },
    { name: 'nothing-is-left-behind', holds: (s) => !s.outcome || s.outcome.left.length === 0 || `${s.outcome.name}: ${s.outcome.left.join(', ')} was left in the project` },
  ],
  liveness: [
    { name: 'every-case-is-played', from: (s) => s.outcome === null, to: (s) => s.outcome !== null },
  ],
};

// ---- ENGINE. No need to edit below this line. ----
// The version of this engine. A project that copied an older one keeps working, and meets the newer checks when it copies this one again.
// To upgrade, replace everything below the ENGINE line and keep the implementation and the model. Nothing here needs a line above it
// except MAX_STATES and MAX_DEPTH, which every engine has read from there.
const ENGINE_VERSION = 2;
// A limit is a whole number, or the run is refused with the name of the limit and what was given. A typo must not switch a bound off, and a
// 0 must not quietly become another number. Infinity is the one way to say that there is no limit.
const settingProblems = [];
const setting = (name, fallback, least, whole = true) => {
  const text = process.env[name];
  if (text === undefined) return fallback;
  const value = Number(text);
  if (text.trim() !== '' && (whole ? Number.isInteger(value) : Number.isFinite(value)) && value >= least) return value;
  settingProblems.push(`${name} is ${whole ? 'a whole number' : 'a number'} from ${least}, and it is ${JSON.stringify(text)}`);
  return fallback;
};
for (const [name, value, least] of [['MAX_STATES', MAX_STATES, 1], ['MAX_DEPTH', MAX_DEPTH, 0]]) {
  if (process.env[name] !== undefined && value !== Infinity && !(Number.isInteger(value) && value >= least)) settingProblems.push(`${name} is a whole number from ${least}, and it is ${JSON.stringify(process.env[name])}`);
}
const MAX_PINS = setting('MAX_PINS', 2000, 1); // how many transitions of one step the pinned check asks about
const MAX_OFF_MODEL = setting('MAX_OFF_MODEL', 2000, 1); // how many states are followed after the code accepts a step the model forbids
const PROGRESS_SECONDS = setting('PROGRESS_SECONDS', 15, 0, false); // 0 is off
if (settingProblems.length) {
  console.error(`The settings cannot be read.\n${settingProblems.map((problem) => `  ${problem}`).join('\n')}`);
  process.exit(2);
}
const startedAt = Date.now();
let lastSaid = startedAt;
// A long run says that it is alive, on stderr so the answer on stdout stays clean. The explorer is one synchronous loop, so it asks the clock itself.
function progress(what) {
  if (!PROGRESS_SECONDS) return;
  const now = Date.now();
  if (now - lastSaid < PROGRESS_SECONDS * 1000) return;
  lastSaid = now;
  process.stderr.write(`still going after ${Math.round((now - startedAt) / 1000)} s: ${what()}\n`);
}
// A model that cannot be run is refused with a sentence and exit 2, before anything is said about it.
const cannotRead = (what) => { console.error(`The model cannot be read.\n  ${what}`); process.exit(2); };
const why = (error) => (error instanceof Error ? error.message : String(error));
const canon = (value) => {
  try {
    return JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]]))
      : item));
  } catch (error) {
    return cannotRead(`a state or a value is not plain JSON data, and states are compared as text: ${why(error)}`);
  }
};
const say = (value) => { const text = JSON.stringify(value) ?? String(value); return text.length > 150 ? `${text.slice(0, 147)}...` : text; };
const labelOf = (action, param) => (param === undefined ? action.name : `${action.name}(${JSON.stringify(param)})`);
const english = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const verdict = (value) => (value === true || value === undefined ? null : typeof value === 'string' ? value : 'it is false');
// The model's own functions can throw. In a check of a state the run reached, a throw is that check failing, as a sentence with the step that led there.
// In the definition of the model (init, params, pre, terminal, a liveness test) it is a model that cannot be read, and nothing is said about it.
const thrown = (error) => `it threw: ${why(error)}`;
// A postcondition is one function or a list of clauses. The first clause that does not hold is the answer, as its sentence.
const firstBad = (post, ...args) => {
  for (const clause of [post ?? []].flat()) {
    let bad;
    try { bad = verdict(clause(...args)); } catch (error) { bad = thrown(error); }
    if (bad) return bad;
  }
  return null;
};
const invariantBad = (invariant, state) => { try { return verdict(invariant.holds(state)); } catch (error) { return thrown(error); } };
const reasoned = (value) => typeof value === 'string' && value.trim().length >= 12;

// A model that cannot be read is refused before anything is explored. An opt-out is a sentence with a reason, never a bare false.
const REFUSALS = ['either', 'throw', 'unchanged'];
const refusalOf = (action) => { const style = action.refuses ?? model.refuses ?? 'either'; return style === true ? 'either' : style; };
const problems = [];
if (model.refuses !== undefined && !REFUSALS.includes(model.refuses)) problems.push(`refuses on the model is 'throw', 'unchanged' or 'either', and it is ${say(model.refuses)}`);
if (model.pinned !== undefined && !reasoned(model.pinned)) problems.push('pinned on the model takes a sentence that says why the changed fields are not asked about. Leave it out to keep the check on');
for (const action of model.actions) {
  const at = `the step ${action.name}: `;
  if (![undefined, true, false, ...REFUSALS].includes(action.refuses)) problems.push(`${at}refuses is 'throw', 'unchanged', 'either' or false, and it is ${say(action.refuses)}`);
  if (action.leavesOut !== undefined && !reasoned(action.leavesOut)) problems.push(`${at}leavesOut takes a sentence that says why the values are left out. Leave it out to keep the check on`);
  if (action.pinned !== undefined && !reasoned(action.pinned)) problems.push(`${at}pinned takes a sentence that says why the changed fields are not asked about. Leave it out to keep the check on`);
  if (action.free !== undefined && (!action.free || typeof action.free !== 'object' || Array.isArray(action.free) || !Object.values(action.free).every(reasoned))) problems.push(`${at}free is { field: 'why' }, a sentence for each field`);
}
if (problems.length) {
  console.error(`The model cannot be read.\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
  process.exit(2);
}

const keys = [];
const states = [];
const depths = [];
const out = [];
const parent = [];
const off = []; // true for a state that exists only because the code accepted a step the model forbids, or that came from one
const seen = new Map();
let truncated = false;
const stoppedBy = new Set(); // which limit ended the search: states, depth or off-model
let offCount = 0;
let transitions = 0;

const results = new Map(); // check name -> { ok, detail, trace, count }
const register = (name) => { if (!results.has(name)) results.set(name, { ok: true, more: 0, count: 0 }); return results.get(name); };
// The steps to a failure are built only for the first one, because a long run of failures must not cost a path each.
function fail(name, message, at, extra) {
  const entry = register(name);
  if (!entry.ok) { entry.more += 1; return; }
  entry.ok = false;
  entry.message = message;
  entry.labels = at === null ? [] : [...pathTo(at), ...(extra ? [extra] : [])];
  entry.at = at;
}
const pathTo = (index) => { const labels = []; for (let at = index; parent[at]; at = parent[at][0]) labels.unshift(parent[at][1]); return labels; };

function discover(state, from, label) {
  const key = canon(state);
  const known = seen.get(key);
  if (known !== undefined) return known;
  // A guard that is missing can let the code open an endless set of states, such as a payment that may be negative. The ones that come from a
  // step the model forbids are followed so the invariants judge them, up to MAX_OFF_MODEL, and the search says it was cut there.
  const outside = (typeof label === 'string' && label.startsWith('!')) || (from !== null && off[from]);
  if (outside && offCount >= MAX_OFF_MODEL) { truncated = true; stoppedBy.add('off-model'); return -1; }
  if (states.length >= MAX_STATES) { truncated = true; stoppedBy.add('states'); return -1; }
  const index = states.length;
  seen.set(key, index);
  keys.push(key);
  states.push(state);
  depths.push(from === null ? 0 : depths[from] + 1);
  out.push([]);
  off.push(outside);
  if (outside) offCount += 1;
  parent.push(from === null ? null : [from, label]);
  return index;
}

let initial;
try { initial = model.init(); } catch (error) { cannotRead(`init threw: ${why(error)}`); }
const startStates = Array.isArray(initial) ? initial : [initial];
for (const state of startStates) discover(state, null, null);
// The pinned check asks about fields, so it needs states that have them.
const fielded = startStates.every((state) => Boolean(state) && typeof state === 'object' && !Array.isArray(state));
// A step that hands back nothing, or a thing that is not a state, has not made a state. It is reported, and no state is followed from it.
const isState = (value) => value !== undefined && (!fielded || (value !== null && typeof value === 'object' && !Array.isArray(value)));
for (const invariant of model.invariants ?? []) register('inv:' + invariant.name);
for (const action of model.actions) {
  register('guard:' + action.name);
  register('post:' + action.name);
  if (fielded) register('pinned:' + action.name);
  if (action.params) register('values:' + action.name);
}
register('pure');
register('deadlock');
register('coverage');
const fired = new Set();
const terminal = model.terminal ?? (() => false);
const stops = (state) => { try { return Boolean(terminal(state)); } catch (error) { return cannotRead(`terminal threw on ${say(state)}: ${why(error)}`); } };

// Two notebooks the loop fills for the checks that run after it. tried: which values each step was run with, whether pre accepted them, and whether
// they were refused where the step could run (live: pre said yes to some value of the list in that state). A value refused in a state where pre refuses
// every value was refused because of the state, and says nothing about the value. kept: some of the transitions each step made, the state before it,
// the value and the state after it.
const tried = new Map();
const kept = new Map();
const noteTried = (action, param, allowed, live) => {
  const book = tried.get(action.name) ?? new Map();
  tried.set(action.name, book);
  const key = canon(param);
  const row = book.get(key) ?? { value: param, allowed: false, refused: false, live: false };
  if (allowed) row.allowed = true; else if (live) row.refused = true;
  if (live) row.live = true;
  book.set(key, row);
};
const keep = (action, at, param, next) => {
  if (!fielded) return;
  const book = kept.get(action.name) ?? { total: 0, list: [] };
  kept.set(action.name, book);
  book.total += 1;
  if (book.list.length < MAX_PINS) book.list.push({ at, param, next });
};

for (let i = 0; i < states.length; i += 1) {
  let state = states[i];
  if ((i & 15) === 0) progress(() => 'visited ' + i + ' of the ' + states.length + ' states found so far, ' + transitions + ' transitions');
  for (const invariant of model.invariants ?? []) {
    const entry = register('inv:' + invariant.name);
    entry.count += 1;
    const bad = invariantBad(invariant, state);
    if (bad) fail('inv:' + invariant.name, bad, i);
  }
  if (depths[i] >= MAX_DEPTH) { truncated = true; stoppedBy.add('depth'); continue; }
  let enabledCount = 0;
  for (const action of model.actions) {
    const guard = register('guard:' + action.name);
    let list = [undefined];
    if (action.params) {
      try { list = action.params(state); } catch (error) { cannotRead(`the step ${action.name}: params threw on ${say(state)}: ${why(error)}`); }
      if (!Array.isArray(list)) cannotRead(`the step ${action.name}: params returns a list of values, and it returned ${say(list)} on ${say(state)}`);
    }
    // pre answers for every value of the list before any of them is run. The step can run in this state when pre says yes to some value (live),
    // and only then does a refusal of another value say something about that value.
    const answers = list.map((param) => {
      try { return Boolean(action.pre(state, param)); } catch (error) { return cannotRead(`the step ${action.name}: pre threw on ${say(state)}${param === undefined ? '' : ` with ${say(param)}`}: ${why(error)}`); }
    });
    const live = answers.some(Boolean);
    for (const [at, param] of list.entries()) {
      const label = labelOf(action, param);
      const allowed = answers[at];
      // values and pinned ask about the model's own states. A state that exists only because the code accepted a forbidden step would give
      // them values and transitions the model never meant.
      if (action.params && !off[i]) noteTried(action, param, allowed, live);
      if (allowed) {
        enabledCount += 1;
        let next;
        try {
          next = action.apply(state, param);
        } catch (error) {
          fail('guard:' + action.name, 'the model allows ' + label + ' but the implementation refused it: ' + why(error), i, label);
          continue;
        }
        fired.add(action.name);
        if (!isState(next)) {
          fail('post:' + action.name, label + ' returned ' + say(next) + ', and that is not a state' + (fielded ? ' (an object with fields)' : ''), i, label);
          continue;
        }
        guard.count += 1;
        if (canon(state) !== keys[i]) {
          fail('pure', label + ' changed the state it was given. Return a new state and leave the old one alone', i, label);
          states[i] = JSON.parse(keys[i]);
          state = states[i];
        }
        const post = register('post:' + action.name);
        post.count += 1;
        const bad = firstBad(action.post, state, next, param);
        if (bad) fail('post:' + action.name, bad, i, label);
        const target = discover(next, i, label);
        transitions += 1;
        if (target !== -1) out[i].push([label, target]);
        if (!off[i]) keep(action, i, param, next);
      } else if (action.refuses !== false) {
        // How the model wants a refusal to look: an error, the state back as it was, or either one.
        const style = refusalOf(action);
        let applied = null;
        let raised = false;
        try {
          applied = action.apply(state, param);
        } catch {
          raised = true;
        }
        if (canon(state) !== keys[i]) {
          fail('pure', label + ' changed the state it was given although the model refuses it. Return a new state and leave the old one alone', i, label);
          states[i] = JSON.parse(keys[i]);
          state = states[i];
        }
        if (raised) {
          if (style === 'unchanged') fail('guard:' + action.name, 'the model forbids ' + label + ' and expects the state back as it was, but the implementation raised an error', i, label);
          else guard.count += 1;
          continue;
        }
        if (!isState(applied)) {
          fail('guard:' + action.name, 'the model forbids ' + label + ' but the implementation returned ' + say(applied) + ' instead of refusing it, and that is not a state', i, label);
          continue;
        }
        if (canon(applied) === keys[i]) {
          if (style === 'throw') fail('guard:' + action.name, 'the model forbids ' + label + ' and expects an error, but the implementation returned the state unchanged', i, label);
          else guard.count += 1;
        } else {
          fail('guard:' + action.name, 'the model forbids ' + label + ' but the implementation accepted it and changed the state to ' + say(applied), i, label);
          // What the code really does is reachable too, so the invariants judge it. A step the code accepts and the spec forbids is marked with a !.
          const target = discover(applied, i, '!' + label);
          transitions += 1;
          if (target !== -1) out[i].push(['!' + label, target]);
        }
      }
    }
  }
  if (enabledCount === 0 && !stops(state)) fail('deadlock', 'no step is possible and the model does not call this a stopping point', i);
}

const exhaustive = !truncated;
const never = model.actions.filter((action) => !fired.has(action.name) && action.optional !== true).map((action) => action.name);
if (never.length && exhaustive) fail('coverage', 'these steps were never possible in any reachable state: ' + never.join(', ') + '. Check the model, or mark one optional', null);

// values:<step>. A guard is only checked against a value somebody tried, so the list of values is itself checked. A step that is only
// ever tried with 1 to 3 cannot tell a deleted guard from a kept one. Zero, a negative, a fraction and a value past each limit are asked for.
function checkValues(action) {
  const entry = register('values:' + action.name);
  const rows = [...(tried.get(action.name)?.values() ?? [])];
  if (rows.length === 0) { entry.note = 'no value was tried'; return; }
  const shown = say(rows.map((row) => row.value));
  if (action.leavesOut !== undefined) { entry.note = 'tried ' + shown + '. Some kinds of value are left out on purpose: ' + action.leavesOut; return; }
  // A value counts where the step can run. In a state where pre refuses every value the refusal comes from the state, so a fraction that was only
  // offered there never reached the guard that tells a whole number from a fraction.
  const live = rows.filter((row) => row.live);
  if (live.length === 0) { entry.note = 'tried ' + shown + ', but in no state could the step run, so no guard was asked about any of it'; return; }
  // Zero, a negative and a fraction are asked of a step on numbers. A value that is not a number and that the model refuses (a null, an undefined, a word)
  // is a probe of the type test: it is left out of the question and does not switch it off, so a list of 1, 2, 3 and null is asked for the same kinds as
  // a list of 1, 2 and 3. A step that the model lets take a value that is not a number is not a step on numbers. A list with no number in it is one of those,
  // because in a state where the step can run the model accepts some value of the list.
  if (live.some((row) => row.allowed && typeof row.value !== 'number')) { entry.note = 'tried ' + shown + '. They are not all numbers, so zero, a negative and a fraction are not asked for'; return; }
  const numeric = live.filter((row) => typeof row.value === 'number');
  const values = numeric.map((row) => row.value);
  const accepted = numeric.filter((row) => row.allowed).map((row) => row.value);
  const refused = numeric.filter((row) => row.refused).map((row) => row.value);
  const missing = [];
  const deadOnly = [];
  for (const [kind, is] of [['zero', (value) => value === 0], ['a negative', (value) => value < 0], ['a fraction', (value) => Number.isFinite(value) && !Number.isInteger(value)]]) {
    if (values.some((value) => is(value))) continue;
    missing.push(kind);
    if (rows.some((row) => !row.live && typeof row.value === 'number' && is(row.value))) deadOnly.push(kind);
  }
  if (accepted.length) {
    const least = Math.min(...accepted);
    const most = Math.max(...accepted);
    if (!refused.some((value) => value > most)) missing.push('a value above ' + most + ', the most the model allows');
    if (!refused.some((value) => value < least)) missing.push('a value below ' + least + ', the least the model allows');
  }
  if (missing.length) {
    const only = deadOnly.length ? ' where the step can run (' + english(deadOnly) + (deadOnly.length === 1 ? ' was' : ' were') + ' tried only in states where pre refuses every value, which asks no guard anything)' : '';
    fail('values:' + action.name, action.name + ' was tried with ' + shown + ' and the list is missing ' + english(missing) + only + '. A guard against a value nobody tried is never checked, so deleting it would pass. Add the values to params and let pre refuse them, or say why they cannot arrive with leavesOut', null);
    return;
  }
  entry.note = 'tried ' + shown;
}

// pinned:<step>. The value of a field after a step has to be said by a postcondition or an invariant. For every field that a step changed,
// other values are put in its place: the field's own values elsewhere in the model (at most 8 of them), one up and one down for a number, and
// the numbers and words that the postconditions of this step and the invariants write out, since a value the spec names is the one most
// likely to be let through. If one of them passes every postcondition and every invariant, nothing pins the field, and a defect that sets it
// wrongly cannot be seen. It is a sample: a value that is in none of those places is not asked about.
const POOL = 8;
const pool = new Map();
const poolCut = new Set(); // the fields that have more values in the model than the pool took
if (fielded) {
  for (const [at, state] of states.entries()) {
    if (off[at]) continue;
    for (const [field, value] of Object.entries(state)) {
      const book = pool.get(field) ?? new Map();
      pool.set(field, book);
      const key = canon(value);
      if (book.size < POOL) book.set(key, value);
      else if (!book.has(key)) poolCut.add(field);
    }
  }
}
const literalsOf = (fn) => {
  const found = { numbers: [], words: [] };
  let source;
  try { source = String(fn); } catch { return found; }
  for (const match of source.matchAll(/(?<![\w.$])\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w$])/g)) found.numbers.push(Number(match[0]));
  for (const match of source.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)) found.words.push(match[1] ?? match[2]);
  return found;
};
const namedBy = (functions) => {
  const named = { numbers: new Set(), words: new Set() };
  for (const fn of functions) {
    const found = literalsOf(fn);
    for (const number of found.numbers) named.numbers.add(number);
    for (const word of found.words) named.words.add(word);
  }
  return named;
};
const invariantNames = namedBy((model.invariants ?? []).map((invariant) => invariant.holds));
function others(field, actual, named) {
  const list = new Map(pool.get(field) ?? []);
  const add = (value) => list.set(canon(value), value);
  if (typeof actual === 'number' && Number.isFinite(actual)) { add(actual + 1); add(actual - 1); for (const number of named.numbers) add(number); for (const number of invariantNames.numbers) add(number); }
  if (typeof actual === 'string') { for (const word of named.words) add(word); for (const word of invariantNames.words) add(word); }
  list.delete(canon(actual));
  return [...list.values()];
}
// A result is noticed when a postcondition of the step or an invariant says no, or throws.
function noticed(action, before, after, param) {
  if (firstBad(action.post, before, after, param)) return true;
  return (model.invariants ?? []).some((invariant) => invariantBad(invariant, after));
}
function checkPinned(action) {
  const entry = register('pinned:' + action.name);
  const reason = action.pinned ?? model.pinned;
  if (reason !== undefined) { entry.note = 'left out on purpose: ' + reason; return; }
  const book = kept.get(action.name);
  if (!book) { entry.note = 'the step never ran, so no field was asked about'; return; }
  const free = action.free ?? {};
  const named = namedBy([action.post ?? []].flat());
  const asked = new Set();
  const loose = new Map();
  let rejected = 0;
  let most = 0; // the most other values any one field was asked about
  let done = 0;
  for (const { at, param, next } of book.list) {
    const before = states[at];
    done += 1;
    if ((done & 7) === 0) progress(() => 'asking which fields ' + action.name + ' pins, ' + done + ' of ' + book.list.length + ' transitions');
    // A result that a postcondition or an invariant already rejects is reported by that check. Putting another value in it says nothing more.
    if (noticed(action, before, next, param)) { rejected += 1; continue; }
    for (const field of new Set([...Object.keys(before), ...Object.keys(next)])) {
      if (canon(before[field]) === canon(next[field]) || Object.hasOwn(free, field)) continue;
      asked.add(field);
      if (loose.has(field)) continue;
      const alternatives = others(field, next[field], named);
      most = Math.max(most, alternatives.length);
      for (const other of alternatives) {
        if (!noticed(action, before, { ...next, [field]: structuredClone(other) }, param)) {
          loose.set(field, { at, label: labelOf(action, param), was: next[field], other });
          break;
        }
      }
    }
  }
  if (loose.size) {
    const found = [...loose];
    const shown = found.slice(0, 3);
    const names = english(shown.map(([field]) => field)) + (found.length > 3 ? ' and ' + (found.length - 3) + (found.length === 4 ? ' more field' : ' more fields') : '');
    const detail = shown.map(([field, at]) => 'after ' + at.label + ' ' + field + ' is ' + say(at.was) + ' and ' + say(at.other) + ' would pass too').join('; ');
    fail('pinned:' + action.name, 'nothing says what ' + names + (found.length === 1 ? ' is' : ' are') + ' after ' + action.name + ': ' + detail + '. Add a postcondition clause for ' + (found.length === 1 ? 'it' : 'them') + ', name the field under free with the reason, or write pinned on the step when all it does is build the input that the invariants judge', shown[0][1].at, shown[0][1].label);
    return;
  }
  const where = book.total > book.list.length ? ' on ' + book.list.length + ' of ' + book.total + ' transitions' : '';
  // Said on every pass, because a pass here is a sample. The values of a field that the model holds more of than the pool does are said to be cut.
  const cut = [...asked].filter((field) => poolCut.has(field));
  const sample = '. Each was asked against up to ' + most + ' other values, a sample and not a proof' + (cut.length ? ', and the model holds more values of ' + english(cut) + ' than the ' + POOL + ' it was asked with' : '');
  entry.note = asked.size ? [...asked].join(', ') + ' pinned' + where + sample : rejected ? 'every transition was already rejected by a postcondition or an invariant, so no field was asked about' : 'the step changes no field';
}
if (fielded) for (const action of model.actions) checkPinned(action);
for (const action of model.actions) if (action.params) checkValues(action);

// Liveness. Strong fairness: a run that avoids to forever must end in a closed set of states that all avoid to.
function components(allowed) {
  const index = new Array(states.length).fill(-1);
  const low = new Array(states.length).fill(0);
  const onStack = new Array(states.length).fill(false);
  const comp = new Array(states.length).fill(-1);
  const stack = [];
  const comps = [];
  let counter = 0;
  for (let root = 0; root < states.length; root += 1) {
    if (!allowed(root) || index[root] !== -1) continue;
    index[root] = low[root] = counter; counter += 1;
    stack.push(root);
    onStack[root] = true;
    const work = [[root, 0]];
    while (work.length) {
      const frame = work[work.length - 1];
      const v = frame[0];
      if (frame[1] < out[v].length) {
        const w = out[v][frame[1]][1];
        frame[1] += 1;
        if (!allowed(w)) continue;
        if (index[w] === -1) {
          index[w] = low[w] = counter; counter += 1;
          stack.push(w);
          onStack[w] = true;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
      } else {
        work.pop();
        if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
        if (low[v] === index[v]) {
          const members = [];
          let w;
          do { w = stack.pop(); onStack[w] = false; comp[w] = comps.length; members.push(w); } while (w !== v);
          comps.push(members);
        }
      }
    }
  }
  return { comp, comps };
}

const reverse = states.map(() => []);
states.forEach((_, i) => { for (const [, j] of out[i]) if (j >= 0) reverse[j].push(i); });
let fullGraph = null;

function checkLiveness(property) {
  const name = 'live:' + property.name;
  const entry = register(name);
  if (!exhaustive) { entry.ok = false; entry.message = 'not decided. The exploration stopped at a bound, so a state that looks stuck may only be unexplored. Raise MAX_STATES and MAX_DEPTH, or shrink the model'; entry.labels = []; entry.at = null; return; }
  const asked = (which, state) => {
    try { return Boolean(property[which](state)); } catch (error) { return cannotRead(`the liveness property ${property.name}: ${which} threw on ${say(state)}: ${why(error)}`); }
  };
  const goal = states.map((state) => asked('to', state));
  const from = states.map((state) => asked('from', state));
  const starts = from.map((isFrom, i) => isFrom && !goal[i]);
  const count = from.filter(Boolean).length;
  entry.count = count;
  if (count === 0) { entry.ok = false; entry.message = 'vacuous. No reachable state satisfies from, so nothing was checked'; entry.labels = []; entry.at = null; return; }
  const seeds = new Set();
  if ((property.fairness ?? 'strong') === 'strong') {
    fullGraph ??= components(() => true);
    fullGraph.comps.forEach((members, id) => {
      const closed = members.every((v) => out[v].every(([, w]) => fullGraph.comp[w] === id));
      if (closed && members.every((v) => !goal[v])) for (const v of members) seeds.add(v);
    });
  } else {
    const { comps } = components((v) => !goal[v]);
    comps.forEach((members) => {
      const loops = members.length > 1 || out[members[0]].some(([, w]) => w === members[0]);
      if (loops) for (const v of members) seeds.add(v);
    });
    states.forEach((_, v) => { if (!goal[v] && out[v].length === 0) seeds.add(v); });
  }
  // Every state that can reach a seed without passing through to.
  const doomed = new Set(seeds);
  const queue = [...seeds];
  while (queue.length) {
    const v = queue.shift();
    for (const u of reverse[v]) if (!goal[u] && !doomed.has(u)) { doomed.add(u); queue.push(u); }
  }
  const bad = starts.findIndex((isStart, i) => isStart && doomed.has(i));
  if (bad === -1) return;
  // The way from the bad state into the trap, staying away from to.
  const via = new Map([[bad, null]]);
  const walk = [bad];
  let trapped = seeds.has(bad) ? bad : -1;
  for (let at = 0; at < walk.length && trapped === -1; at += 1) {
    for (const [label, w] of out[walk[at]]) {
      if (goal[w] || via.has(w)) continue;
      via.set(w, [walk[at], label]);
      walk.push(w);
      if (seeds.has(w)) { trapped = w; break; }
    }
  }
  const tail = [];
  for (let at = trapped; via.get(at); at = via.get(at)[0]) tail.unshift(via.get(at)[1]);
  entry.ok = false;
  entry.message = 'from ' + say(states[bad]) + ' the run can stay away from to forever. It gets stuck at ' + say(states[trapped]);
  entry.labels = [...pathTo(bad), ...tail];
  entry.at = trapped;
}
for (const property of model.liveness ?? []) checkLiveness(property);

const level = exhaustive ? 'exhaustive' : 'bounded';
const deepest = depths.reduce((most, depth) => Math.max(most, depth), 0);
const describe = (name, entry) => {
  if (!entry.ok) {
    const trace = entry.labels?.length ? ' Steps: ' + entry.labels.join(', ') + '.' : '';
    const more = entry.more ? ' (and ' + entry.more + ' more)' : '';
    return entry.message + more + '.' + trace;
  }
  if (name.startsWith('inv:')) return entry.count + ' states checked, ' + level;
  if (name.startsWith('guard:')) {
    const style = refusalOf(model.actions.find((action) => 'guard:' + action.name === name));
    const how = style === 'throw' ? ', every refusal an error' : style === 'unchanged' ? ', every refusal the state back as it was' : '';
    return entry.count + ' enabled and refused cases agree with the implementation' + how + ', ' + level;
  }
  if (name.startsWith('post:')) return entry.count + ' transitions checked, ' + level;
  if (name.startsWith('values:') || name.startsWith('pinned:')) return entry.note ?? 'ok';
  if (name === 'pure') return 'no apply changed its input';
  if (name === 'deadlock') return 'every state has a step or is a stopping point, ' + level;
  if (name === 'coverage') return exhaustive ? 'every step was possible somewhere, ' + fired.size + ' of ' + model.actions.length : fired.size + ' of ' + model.actions.length + ' steps reached so far. Not decided on a bounded search';
  if (name.startsWith('live:')) return 'holds from ' + entry.count + ' states under ' + ((model.liveness.find((p) => 'live:' + p.name === name).fairness ?? 'strong')) + ' fairness, exhaustive';
  return 'ok';
};
// pinned asks about a sample of values, so its level is sampled in a search that is exhaustive, and bounded in one that is not.
const levelOf = (name) => (name.startsWith('live:') ? level : !exhaustive ? 'bounded' : name.startsWith('pinned:') ? 'sampled' : level);
const checks = [...results].map(([name, entry]) => ({ name, ok: entry.ok, level: levelOf(name), detail: describe(name, entry) }));

// Every opt-out is printed with its reason, next to the assumptions, so a reader sees what the model chose not to be asked.
const optOuts = [];
if (model.pinned !== undefined) optOuts.push('the model is not asked which fields its steps pin: ' + model.pinned);
for (const action of model.actions) {
  if (action.pinned !== undefined) optOuts.push(action.name + ' is not asked which fields it pins: ' + action.pinned);
  if (action.leavesOut !== undefined) optOuts.push(action.name + ' is not tried with every kind of value: ' + action.leavesOut);
  for (const [field, why] of Object.entries(action.free ?? {})) optOuts.push(action.name + ' may set ' + field + ' to anything the invariants allow: ' + why);
  if (action.refuses === false) optOuts.push(action.name + ' is not checked for refusing what pre forbids');
}
const assumptions = [...(model.assumptions ?? []), ...optOuts];

// Which limit ended the search, in words. The first sentence of a bounded search always starts with "The exploration stopped".
const stoppedText = [];
if (stoppedBy.has('states') || stoppedBy.has('depth')) stoppedText.push('The exploration stopped at ' + (Number.isFinite(MAX_DEPTH) ? MAX_STATES + ' states or depth ' + MAX_DEPTH : MAX_STATES + ' states') + '.');
if (stoppedBy.has('off-model')) stoppedText.push((stoppedText.length ? 'It also stopped' : 'The exploration stopped') + ' after following ' + MAX_OFF_MODEL + ' states that exist only because the code accepted a step the model forbids (MAX_OFF_MODEL).');

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ model: model.name, engine: ENGINE_VERSION, exhaustive, stoppedBy: [...stoppedBy], states: states.length, transitions, depth: deepest, assumptions, checks }, null, 2));
} else {
  console.log('Model ' + model.name + '. ' + states.length + ' states, ' + transitions + ' transitions, deepest path ' + deepest + '.');
  console.log(exhaustive
    ? 'Exhaustive. Every reachable state was visited, so a pass is a proof for this model and these bounds.'
    : 'BOUNDED. ' + stoppedText.join(' ') + ' A pass means nothing was found in what was visited, not a proof.');
  for (const line of assumptions) console.log('  assumes ' + line);
  for (const check of checks) console.log((check.ok ? 'pass' : 'FAIL') + '  ' + check.name + '. ' + check.detail);
}
process.exitCode = checks.every((check) => check.ok) ? 0 : 1;
