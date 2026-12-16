// The agent hooks: what a host sends, what the hook answers, and that it stays quiet when it has nothing
// certain to say. A hook that talks too much teaches the model to ignore it; one that fails loudly
// breaks the agent's work.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { projectGodot } from './harness.mjs';
import { lib, runCli } from './helpers.mjs';

const payload = await lib('hooks/payload.mjs');
const { postEdit, godotFile, renderProblems, stateFolder, EXTENSIONS } = await lib('hooks/post-edit.mjs');
const { sessionCard, projectNear } = await lib('hooks/session-card.mjs');
const { io } = await lib('cli/io.mjs');

const GODOT3_SCRIPT = 'extends KinematicBody2D\n\nvar speed = 200\n\nfunc _physics_process(delta):\n\tvar v = Vector2(speed, 0)\n\tv = move_and_slide(v)\n';
const CLEAN_SCRIPT = 'extends CharacterBody2D\n\nvar speed := 200.0\n\nfunc _physics_process(_delta: float) -> void:\n\tvelocity = Vector2(speed, 0)\n\tmove_and_slide()\n';
const SLOW_SCRIPT = 'extends Node2D\n\nfunc _process(delta):\n\tposition.x += 2\n';

/** A project in a fresh folder; `files` maps a relative path to its text. */
function project(files = {}, { version = '4.2', toml = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-hook-'));
  writeFileSync(join(root, 'project.godot'), projectGodot(version));
  if (toml !== null) writeFileSync(join(root, '.unslop.toml'), toml);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  const state = mkdtempSync(join(tmpdir(), 'unslop-hook-state-'));
  return { root, state, cleanup: () => { rmSync(root, { recursive: true, force: true }); rmSync(state, { recursive: true, force: true }); } };
}

const claudeEdit = (root, rel, session = 's1') => ({ session_id: session, cwd: root, hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: join(root, rel) } });

// ----- what the hosts send -----------------------------------------------------------------------

test('a payload that is not a JSON object is nothing', () => {
  assert.equal(payload.readPayload(''), null);
  assert.equal(payload.readPayload('   '), null);
  assert.equal(payload.readPayload('not json'), null);
  assert.equal(payload.readPayload('[1, 2]'), null);
  assert.equal(payload.readPayload('"text"'), null);
  assert.equal(payload.readPayload(undefined), null);
  assert.deepEqual(payload.readPayload('{"a": 1}'), { a: 1 });
});

test('the host is the one named, else the one whose fields are there', () => {
  assert.equal(payload.hostOf({ session_id: 'x' }), 'claude');
  assert.equal(payload.hostOf(null), 'claude');
  assert.equal(payload.hostOf({ conversation_id: 'c' }), 'cursor');
  assert.equal(payload.hostOf({ workspace_roots: ['/p'] }), 'cursor');
  assert.equal(payload.hostOf({ cursor_version: '1.7' }), 'cursor');
  assert.equal(payload.hostOf({ conversation_id: 'c' }, 'claude'), 'claude', 'a named host wins');
  assert.equal(payload.hostOf({}, 'cursor'), 'cursor');
  assert.equal(payload.hostOf({}, 'something-else'), 'claude', 'an unknown name is ignored');
});

test('the edited file is found in every shape the hosts send', () => {
  const paths = (...names) => names.map((name) => resolve(name));
  const abs = join(tmpdir(), 'game', 'player.gd');
  assert.deepEqual(payload.editedFiles({ tool_input: { file_path: abs } }), [abs], 'Claude Code: tool_input.file_path');
  assert.deepEqual(payload.editedFiles({ file_path: abs, edits: [{ old_string: 'a', new_string: 'b' }] }), [abs], 'Cursor afterFileEdit: file_path');
  assert.deepEqual(payload.editedFiles({ cwd: '/work', tool_input: { file_path: 'scripts/p.gd' } }), paths('/work/scripts/p.gd'), 'a relative path means relative to the working folder');
  assert.deepEqual(payload.editedFiles({ workspace_roots: ['/ws', '/other'], tool_input: { path: 'p.gd', contents: 'x' } }), paths('/ws/p.gd'), 'Cursor postToolUse: tool_input.path against the first workspace root');
  assert.deepEqual(payload.editedFiles({ cwd: '/work', workspace_roots: ['/ws'], tool_input: { path: 'p.gd' } }), paths('/work/p.gd'), 'the working folder comes first');
  assert.deepEqual(payload.editedFiles({ tool_input: { target_file: '/a/b.gd' } }), paths('/a/b.gd'));
  assert.deepEqual(payload.editedFiles({ tool_input: { notebook_path: '/a/n.gd' } }), paths('/a/n.gd'));
  assert.deepEqual(payload.editedFiles({ tool_input: { filePath: '/a/camel.gd' } }), paths('/a/camel.gd'));
  assert.deepEqual(payload.editedFiles({ cwd: '/work', tool_input: { edits: [{ path: 'a.gd' }, { file_path: '/b.gd' }, 'junk', null] } }), paths('/work/a.gd', '/b.gd'), 'a list of edits, each with its own path');
  assert.deepEqual(payload.editedFiles({ cwd: '   ', workspace_roots: [7, '/ws'], tool_input: { path: 'p.gd' } }), paths('/ws/p.gd'), 'a blank working folder and a root that is not text are passed over');
  assert.deepEqual(payload.editedFiles({ tool_input: { path: 'p.gd' } }, '/fallback'), paths('/fallback/p.gd'), 'with nothing named, the folder the hook was started in');
  assert.deepEqual(payload.editedFiles({ file_path: '/a/b.gd', tool_input: { file_path: '/a/b.gd', edits: [{ path: '/a/c.gd' }] } }), paths('/a/b.gd', '/a/c.gd'), 'each file once');
  assert.deepEqual(payload.editedFiles({ file_path: 42, tool_input: { file_path: '' } }), [], 'what is not a path is not read as one');
  assert.deepEqual(payload.editedFiles(null), []);
  assert.deepEqual(payload.editedFiles({ tool_input: 'text' }), []);
});

test('the session is named by Claude Code or by Cursor, and one name stands in when neither', () => {
  assert.equal(payload.sessionOf({ session_id: 'abc' }), 'abc');
  assert.equal(payload.sessionOf({ conversation_id: 'conv' }), 'conv');
  assert.equal(payload.sessionOf({}), 'none');
  assert.equal(payload.sessionOf(null), 'none');
  assert.equal(payload.sessionOf({ session_id: 'x'.repeat(200) }).length, 80);
});

test('Claude Code reads a problem as exit 2 on standard error, Cursor as JSON context; nothing to say is silence', () => {
  assert.deepEqual(payload.answer('claude', 'post-edit', 'two problems'), { out: '', err: 'two problems\n', code: 2 });
  assert.deepEqual(payload.answer('claude', 'session-start', 'a card'), { out: 'a card\n', err: '', code: 0 });
  assert.deepEqual(payload.answer('cursor', 'post-edit', 'two problems'), { out: '{"additional_context":"two problems"}\n', err: '', code: 0 });
  assert.deepEqual(payload.answer('cursor', 'session-start', 'a card'), { out: '{"additional_context":"a card"}\n', err: '', code: 0 });
  assert.deepEqual(payload.answer('claude', 'post-edit', null), { out: '', err: '', code: 0 });
  assert.deepEqual(payload.answer('cursor', 'post-edit', null), { out: '{}\n', err: '', code: 0 }, 'Cursor wants JSON even for nothing');
});

// ----- which files count -------------------------------------------------------------------------

test('scripts, scenes, resources and shaders of a project count; plugins, the editor cache and other files do not', () => {
  const t = project({ 'a.gd': '', 'scenes/b.tscn': '', 'c.tres': '', 'fx.gdshader': '', 'inc.gdshaderinc': '', 'notes.md': '', 'addons/plug/p.gd': '', '.godot/x.gd': '', 'tools/addons/y.gd': '' });
  try {
    assert.deepEqual(godotFile(join(t.root, 'a.gd')), { root: t.root, rel: 'a.gd' });
    assert.deepEqual(godotFile(join(t.root, 'scenes', 'b.tscn')), { root: t.root, rel: 'scenes/b.tscn' });
    for (const ok of ['c.tres', 'fx.gdshader', 'inc.gdshaderinc']) assert.ok(godotFile(join(t.root, ok)), ok);
    assert.equal(godotFile(join(t.root, 'notes.md')), null, 'not Godot code');
    assert.equal(godotFile(join(t.root, 'addons', 'plug', 'p.gd')), null, 'a plugin is not the game');
    assert.equal(godotFile(join(t.root, '.godot', 'x.gd')), null, 'the editor cache is not the game');
    assert.ok(godotFile(join(t.root, 'tools', 'addons', 'y.gd')), 'only the top addons folder is out of bounds');
    assert.equal(godotFile(join(tmpdir(), 'unslop-nowhere', 'z.gd')), null, 'a script outside any project');
    assert.equal(godotFile(join(t.root, 'A.GD'))?.rel, 'A.GD', 'the extension is not case sensitive');
    assert.deepEqual([...EXTENSIONS].sort(), ['.gd', '.gdshader', '.gdshaderinc', '.tres', '.tscn']);
  } finally {
    t.cleanup();
  }
});

// ----- what it says after an edit ----------------------------------------------------------------

test('a Godot 3 script that was just written is reported, with where, what and where to look', () => {
  const t = project({ 'player.gd': GODOT3_SCRIPT });
  try {
    const r = postEdit(claudeEdit(t.root, 'player.gd'), { command: 'unslop', folder: t.state });
    assert.equal(r.skipped, null);
    assert.deepEqual(r.findings.map((f) => f.id).sort(), ['V001', 'V005']);
    const lines = r.context.split('\n');
    assert.equal(lines[0], 'unslop-godot: 2 problems in player.gd (target Godot 4.2)');
    assert.match(lines[1], /^ +1: V001 `KinematicBody2D` is the Godot 3 name/);
    assert.match(lines[2], /^ +7: V005 `move_and_slide\(\)` takes no arguments/);
    assert.equal(lines.at(-1), 'Fix these before you continue. Details: unslop explain V001 V005', 'one command for every rule that is listed');
    assert.equal(lines.length, 4);
  } finally {
    t.cleanup();
  }
});

test('a scene that names a script that is not there is reported too', () => {
  const t = project({ 'level.tscn': '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://missing.gd" id="1"]\n\n[node name="Level" type="Node2D"]\nscript = ExtResource("1")\n' });
  try {
    const r = postEdit(claudeEdit(t.root, 'level.tscn'), { command: 'unslop', folder: t.state });
    assert.match(r.context, /unslop-godot: 1 problem in level\.tscn \(target Godot 4\.2\)\n +3: F002 `res:\/\/missing\.gd` does not exist\./);
  } finally {
    t.cleanup();
  }
});

test('it is silent when nothing is certain: clean code, a warning only, a file that is not Godot code', () => {
  const t = project({ 'clean.gd': CLEAN_SCRIPT, 'slow.gd': SLOW_SCRIPT, 'notes.md': '# notes\n' });
  try {
    const opts = { command: 'unslop', folder: t.state };
    assert.deepEqual(postEdit(claudeEdit(t.root, 'clean.gd'), opts), { context: null, skipped: 'nothing certain', findings: [] });
    const slow = postEdit(claudeEdit(t.root, 'slow.gd'), opts);
    assert.equal(slow.context, null, 'a frame-rate warning is for the scan, not for an interruption');
    assert.equal(slow.skipped, 'nothing certain');
    assert.deepEqual(postEdit(claudeEdit(t.root, 'notes.md'), opts), { context: null, skipped: 'not a Godot file', findings: [] });
    assert.deepEqual(postEdit(null, opts), { context: null, skipped: 'not a Godot file', findings: [] });
    assert.deepEqual(postEdit({ tool_input: {} }, opts), { context: null, skipped: 'not a Godot file', findings: [] });
  } finally {
    t.cleanup();
  }
});

test('each finding is said once in a session; a new session hears it again; a fixed file stops it', () => {
  const t = project({ 'player.gd': GODOT3_SCRIPT });
  try {
    const opts = { command: 'unslop', folder: t.state };
    const first = postEdit(claudeEdit(t.root, 'player.gd', 'one'), opts);
    assert.equal(first.findings.length, 2);
    const again = postEdit(claudeEdit(t.root, 'player.gd', 'one'), opts);
    assert.deepEqual(again, { context: null, skipped: 'already said', findings: again.findings }, 'the same problem is not repeated');
    assert.equal(again.findings.length, 2, 'it still knows about them');
    const other = postEdit(claudeEdit(t.root, 'player.gd', 'two'), opts);
    assert.equal(other.findings.length, 2, 'another session starts fresh');

    // The model fixes one and writes a new mistake: only the new one is news.
    writeFileSync(join(t.root, 'player.gd'), GODOT3_SCRIPT.replace('extends KinematicBody2D', 'extends CharacterBody2D').replace('Vector2(speed, 0)', 'Vector2(speed, 0)\n\tvar x = OS.get_ticks_msec()'));
    const news = postEdit(claudeEdit(t.root, 'player.gd', 'one'), opts);
    assert.ok(news.findings.length >= 1);
    assert.ok(!news.findings.some((f) => f.id === 'V005'), 'V005 was said already');
    assert.ok(!news.context?.includes('V005'));
  } finally {
    t.cleanup();
  }
});

test('the same line moved down by an edit above it is the same problem', () => {
  const t = project({ 'player.gd': GODOT3_SCRIPT });
  try {
    const opts = { command: 'unslop', folder: t.state };
    assert.equal(postEdit(claudeEdit(t.root, 'player.gd'), opts).findings.length, 2);
    writeFileSync(join(t.root, 'player.gd'), `# a comment added above\n# and another\n${GODOT3_SCRIPT}`);
    const moved = postEdit(claudeEdit(t.root, 'player.gd'), opts);
    assert.equal(moved.skipped, 'already said', 'the line numbers changed, the mistakes did not');
  } finally {
    t.cleanup();
  }
});

test('.unslop.toml hook = "off" silences it', () => {
  const t = project({ 'player.gd': GODOT3_SCRIPT }, { toml: 'hook = "off"\n' });
  try {
    const r = postEdit(claudeEdit(t.root, 'player.gd'), { command: 'unslop', folder: t.state });
    assert.equal(r.context, null);
    assert.equal(r.skipped, 'turned off');
    assert.equal(sessionCard(t.root, 'unslop'), null, 'the card is silent as well');
  } finally {
    t.cleanup();
  }
});

test('a long list is cut after six lines and says how to see the rest', () => {
  const findings = Array.from({ length: 9 }, (_, i) => ({ id: 'V001', file: 'player.gd', line: i + 1, message: `problem number ${i + 1}` }));
  const text = renderProblems(findings, { command: 'unslop', target: '4.2', single: 'player.gd' });
  const lines = text.split('\n');
  assert.equal(lines[0], 'unslop-godot: 9 problems in player.gd (target Godot 4.2)');
  assert.equal(lines.filter((l) => /problem number/.test(l)).length, 6);
  assert.equal(lines[7], '  …and 3 more: unslop scan --files player.gd');
  assert.equal(lines.length, 9);
  const long = renderProblems([{ id: 'T001', file: 'a.gd', line: 3, message: `${'x'.repeat(400)} and the end` }], { command: 'unslop', target: '4.2' });
  assert.match(long.split('\n')[1], /x and the end$/, 'a message the agent is told to act on is never cut short');
  const two = renderProblems([{ id: 'V001', file: 'a.gd', line: 1, message: 'm' }, { id: 'V002', file: 'b.gd', line: 2, message: 'n' }], { command: 'unslop', target: '4.2' });
  assert.match(two, /2 problems in 2 files/);
  assert.match(two, /a\.gd:1: V001 m/);
});

// A project whose main scene is a file that is not there: a problem that no edit of a script made.
const NO_MAIN_SCENE = (root) => {
  const file = join(root, 'project.godot');
  writeFileSync(file, readFileSync(file, 'utf8').replace('config/name="fixture"\n', 'config/name="fixture"\nrun/main_scene="res://scenes/gone.tscn"\n'));
};

test('the list is the problems in the file that was edited: one in another file is a line below it, said once, and never alone', () => {
  const t = project({ 'scripts/player.gd': GODOT3_SCRIPT, 'scripts/clean.gd': CLEAN_SCRIPT });
  NO_MAIN_SCENE(t.root);
  try {
    const opts = { command: 'unslop', folder: t.state };
    const alone = postEdit(claudeEdit(t.root, 'scripts/clean.gd', 'a'), opts);
    assert.equal(alone.context, null, 'a clean edit has nothing to answer for, and a project problem is no reply to it');
    assert.equal(alone.skipped, 'nothing in the edited files');

    const r = postEdit(claudeEdit(t.root, 'scripts/player.gd', 'a'), opts);
    const lines = r.context.split('\n');
    assert.equal(lines[0], 'unslop-godot: 2 problems in scripts/player.gd (target Godot 4.2)', 'the path from the project folder, not the file name');
    assert.deepEqual(r.findings.map((f) => f.file), ['scripts/player.gd', 'scripts/player.gd'], 'only the edited file is in the list');
    assert.equal(lines[3], 'Fix these before you continue. Details: unslop explain V001 V005', 'a command for each rule that is listed');
    assert.match(lines[4], /^Also open, not from this edit: project\.godot:\d+ P003\. Leave it unless the user asks; unslop scan lists it\.$/);
    assert.equal(lines.length, 5);

    const again = postEdit(claudeEdit(t.root, 'scripts/player.gd', 'a'), opts);
    assert.equal(again.context, null, 'what was said is not said again');
    const later = postEdit(claudeEdit(t.root, 'scripts/player.gd', 'b'), opts);
    assert.match(later.context, /Also open, not from this edit: project\.godot:\d+ P003\./, 'another session hears it again');
  } finally {
    t.cleanup();
  }
});

test('files in a folder, named with a space, are shown from the project folder and typed as one word', () => {
  const t = project({ 'my scripts/a b.gd': Array.from({ length: 8 }, (_, i) => `func f${i}():\n\tvar v${i} = move_and_slide(Vector2(${i}, 0))\n`).join('\n').replace(/^/, 'extends CharacterBody2D\n\n') });
  try {
    const r = postEdit(claudeEdit(t.root, 'my scripts/a b.gd'), { command: 'unslop', folder: t.state });
    assert.match(r.context, /^unslop-godot: 8 problems in my scripts\/a b\.gd /);
    assert.match(r.context, /…and 2 more: unslop scan --files "my scripts\/a b\.gd"\n/);
  } finally {
    t.cleanup();
  }
});

test('what the hook remembers is kept small: a day, twenty sessions, four hundred findings', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const t0 = Date.UTC(2026, 0, 1);
  const t = project({ 'player.gd': GODOT3_SCRIPT });
  try {
    const at = (now) => ({ command: 'unslop', folder: t.state, now });
    const saved = () => {
      const [file, ...others] = readdirSync(t.state);
      assert.deepEqual(others, [], 'one file for the project, nothing left over');
      return JSON.parse(readFileSync(join(t.state, file), 'utf8'));
    };
    postEdit(claudeEdit(t.root, 'player.gd', 'old'), at(t0));
    postEdit(claudeEdit(t.root, 'player.gd', 'recent'), at(t0 + DAY - 1000));
    assert.deepEqual(Object.keys(saved().sessions).sort(), ['old', 'recent'], 'a session just under a day old is kept');
    postEdit(claudeEdit(t.root, 'player.gd', 'later'), at(t0 + DAY + 1000));
    assert.deepEqual(Object.keys(saved().sessions).sort(), ['later', 'recent'], 'one a day old is forgotten');
    for (let i = 0; i < 25; i++) postEdit(claudeEdit(t.root, 'player.gd', `s${i}`), at(t0 + DAY + 2000 + i));
    const kept = Object.keys(saved().sessions);
    assert.equal(kept.length, 20);
    assert.ok(kept.includes('s24') && kept.includes('s5') && !kept.includes('s4'), 'the twenty newest');
  } finally {
    t.cleanup();
  }

  const many = Array.from({ length: 450 }, (_, i) => `func f${i}():\n\tvar v${i} = move_and_slide(Vector2(${i}, 0))\n`).join('\n');
  const big = project({ 'big.gd': `extends CharacterBody2D\n\n${many}` });
  try {
    const r = postEdit(claudeEdit(big.root, 'big.gd', 'big'), { command: 'unslop', folder: big.state, now: t0 });
    assert.equal(r.findings.length, 450);
    assert.match(r.context, /^unslop-godot: 450 problems in big\.gd/);
    assert.match(r.context, /…and 444 more: unslop scan --files big\.gd/);
    const [file] = readdirSync(big.state);
    assert.equal(JSON.parse(readFileSync(join(big.state, file), 'utf8')).sessions.big.said.length, 400, 'it remembers the last four hundred');
  } finally {
    big.cleanup();
  }
});

test('where it remembers what it said: the host\'s data folder, else the temp folder', () => {
  assert.equal(stateFolder({ CLAUDE_PLUGIN_DATA: '/data/claude' }), '/data/claude');
  assert.equal(stateFolder({ CURSOR_PLUGIN_DATA: '/data/cursor' }), '/data/cursor');
  assert.equal(stateFolder({ CLAUDE_PLUGIN_DATA: '/data/claude', CURSOR_PLUGIN_DATA: '/data/cursor' }), '/data/claude');
  assert.equal(stateFolder({}), join(tmpdir(), 'unslop-godot-hook'));
});

// ----- the card a session starts with ------------------------------------------------------------

test('the card names the project and its version, writes each command out whole, stays under 700 bytes and says nothing outside a project', () => {
  const t = project({}, { version: '4.3' });
  try {
    const card = sessionCard(t.root, 'node /x/unslop.mjs');
    assert.match(card, /^\[unslop-godot\] Godot project "fixture": target 4\.3 \(project\.godot\)\. Facts cover Godot 4\.0 to 4\.\d+(\.\d+)?\.\n/);
    assert.match(card, /\nCheck a Godot name you are not sure of: node \/x\/unslop\.mjs lookup <Class\.member>\n/, 'a command that can be run as it stands: no path to carry over from another sentence');
    assert.match(card, /\nAfter you edit: node \/x\/unslop\.mjs scan --changed \(not in git: node \/x\/unslop\.mjs scan --files <the files you edited>\)$/, 'and a way to say what changed when the project is not in git');
    assert.ok(Buffer.byteLength(card) <= 700, `${Buffer.byteLength(card)} bytes`);
    const typical = sessionCard(t.root, 'node /Users/someone/Documents/GitHub/my-game/.agents/skills/unslop-godot/scripts/unslop.mjs');
    assert.ok(Buffer.byteLength(typical) <= 700 && typical.includes('/.agents/skills/unslop-godot/scripts/unslop.mjs lookup'), 'a real install path fits');
    const long = sessionCard(t.root, `node ${'/very/long/path'.repeat(12)}/unslop.mjs`);
    assert.ok(Buffer.byteLength(long) <= 700, `${Buffer.byteLength(long)} bytes with a long path`);
    assert.match(long, /Check a Godot name you are not sure of: unslop-godot lookup/, 'a path that does not fit is left out');
    const nowhere = mkdtempSync(join(tmpdir(), 'unslop-nowhere-'));
    try {
      assert.equal(sessionCard(nowhere, 'unslop'), null);
    } finally {
      rmSync(nowhere, { recursive: true, force: true });
    }
  } finally {
    t.cleanup();
  }
});

test('the card finds the project up to four folders above and three below, and passes over plugin demos', () => {
  const t = project({ 'a/b/c/d/deep.gd': '' });
  try {
    assert.equal(projectNear(join(t.root, 'a', 'b', 'c', 'd')).root, t.root, 'four levels up');
    mkdirSync(join(t.root, 'a', 'b', 'c', 'd', 'e'), { recursive: true });
    assert.equal(projectNear(join(t.root, 'a', 'b', 'c', 'd', 'e')), null, 'five levels up is too far');
  } finally {
    t.cleanup();
  }

  const outer = mkdtempSync(join(tmpdir(), 'unslop-outer-'));
  try {
    mkdirSync(join(outer, 'game', 'sub'), { recursive: true });
    writeFileSync(join(outer, 'game', 'project.godot'), projectGodot('4.2'));
    mkdirSync(join(outer, 'zeta'), { recursive: true });
    writeFileSync(join(outer, 'zeta', 'project.godot'), projectGodot('4.2'));
    mkdirSync(join(outer, 'addons', 'plug', 'demo'), { recursive: true });
    writeFileSync(join(outer, 'addons', 'plug', 'demo', 'project.godot'), projectGodot('4.2'));
    mkdirSync(join(outer, '.hidden'), { recursive: true });
    writeFileSync(join(outer, '.hidden', 'project.godot'), projectGodot('4.2'));
    const near = projectNear(outer);
    assert.equal(near.root, join(outer, 'game'), 'the first in path order');
    assert.equal(near.others, 1, 'zeta is counted; the demo under addons and the hidden folder are not');
    const card = sessionCard(outer, 'unslop');
    assert.match(card, /Godot project "fixture" at \S+game \(1 more below\)/);
    mkdirSync(join(outer, 'x', 'y', 'z', 'w', 'v'), { recursive: true });
    writeFileSync(join(outer, 'x', 'y', 'z', 'w', 'v', 'project.godot'), projectGodot('4.2'));
    assert.equal(projectNear(join(outer, 'x')), null, 'four levels down is too far');
    assert.equal(projectNear(join(outer, 'x', 'y')).root, join(outer, 'x', 'y', 'z', 'w', 'v'), 'three levels down is found');
  } finally {
    rmSync(outer, { recursive: true, force: true });
  }
});

test('the card for a Godot 3 project says so and does not offer to port it', () => {
  const root = mkdtempSync(join(tmpdir(), 'unslop-g3-'));
  try {
    writeFileSync(join(root, 'project.godot'), 'config_version=4\n\n[application]\n\nconfig/name="Old Game"\n');
    const card = sessionCard(root, 'unslop');
    assert.match(card, /Godot 3 project "Old Game" \(config_version 4\)\. Scan lists the Godot 3 names; do not port it unasked\./);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a broken .unslop.toml does not stop the card', () => {
  const t = project({}, { toml: 'this is = = not toml\n' });
  try {
    assert.match(sessionCard(t.root, 'unslop'), /Godot project "fixture"/);
  } finally {
    t.cleanup();
  }
});

// ----- the command -------------------------------------------------------------------------------

/** Run the hook command with `stdin` as the host's JSON. */
async function runHook(argv, stdin, cwd) {
  const saved = io.in;
  io.in = async () => stdin;
  try {
    return await runCli(argv, { cwd });
  } finally {
    io.in = saved;
  }
}

test('hook post-edit: Claude Code gets the problems on standard error and exit code 2', async () => {
  const t = project({ 'player.gd': GODOT3_SCRIPT });
  const keep = { ...process.env };
  process.env.CLAUDE_PLUGIN_DATA = t.state;
  try {
    const r = await runHook(['hook', 'post-edit', '--host', 'claude'], JSON.stringify(claudeEdit(t.root, 'player.gd')), t.root);
    assert.equal(r.code, 2);
    assert.equal(r.out, '');
    assert.match(r.err, /^unslop-godot: 2 problems in player\.gd \(target Godot 4\.2\)\n/);
    assert.match(r.err.split('\n').at(-2), /^Fix these before you continue\. Details: (node \S+|unslop-godot) explain V001 V005$/, 'the command is the one that ran the hook, whatever the folder is called');
    const second = await runHook(['hook', 'post-edit', '--host', 'claude'], JSON.stringify(claudeEdit(t.root, 'player.gd')), t.root);
    assert.deepEqual([second.code, second.out, second.err], [0, '', ''], 'said once');
  } finally {
    process.env.CLAUDE_PLUGIN_DATA = keep.CLAUDE_PLUGIN_DATA ?? '';
    if (keep.CLAUDE_PLUGIN_DATA === undefined) delete process.env.CLAUDE_PLUGIN_DATA;
    t.cleanup();
  }
});

test('hook post-edit: Cursor gets JSON with the problems as additional_context and exit code 0', async () => {
  const t = project({ 'player.gd': GODOT3_SCRIPT });
  const keep = process.env.CURSOR_PLUGIN_DATA;
  process.env.CURSOR_PLUGIN_DATA = t.state;
  try {
    const body = { conversation_id: 'c1', workspace_roots: [t.root], cursor_version: '1.7.2', hook_event_name: 'postToolUse', tool_name: 'Write', tool_input: { path: 'player.gd', contents: GODOT3_SCRIPT } };
    const r = await runHook(['hook', 'post-edit'], JSON.stringify(body), tmpdir());
    assert.equal(r.code, 0);
    assert.equal(r.err, '');
    const reply = JSON.parse(r.out);
    assert.deepEqual(Object.keys(reply), ['additional_context']);
    assert.match(reply.additional_context, /^unslop-godot: 2 problems in player\.gd/);
    const afterEdit = { conversation_id: 'c2', workspace_roots: [t.root], file_path: join(t.root, 'player.gd'), edits: [{ old_string: 'a', new_string: 'b' }] };
    const edited = await runHook(['hook', 'post-edit'], JSON.stringify(afterEdit), tmpdir());
    assert.match(JSON.parse(edited.out).additional_context, /2 problems in player\.gd/, 'afterFileEdit carries the file at the top');
  } finally {
    if (keep === undefined) delete process.env.CURSOR_PLUGIN_DATA;
    else process.env.CURSOR_PLUGIN_DATA = keep;
    t.cleanup();
  }
});

test('hook: nothing, junk or a failure is silence and exit code 0', async () => {
  const t = project({ 'clean.gd': CLEAN_SCRIPT });
  try {
    assert.deepEqual(pick(await runHook(['hook', 'post-edit', '--host', 'claude'], '', t.root)), [0, '', '']);
    assert.deepEqual(pick(await runHook(['hook', 'post-edit', '--host', 'claude'], 'not json {', t.root)), [0, '', '']);
    assert.deepEqual(pick(await runHook(['hook', 'post-edit', '--host', 'claude'], JSON.stringify(claudeEdit(t.root, 'clean.gd')), t.root)), [0, '', '']);
    assert.deepEqual(pick(await runHook(['hook', 'post-edit', '--host', 'cursor'], '', t.root)), [0, '{}\n', ''], 'Cursor wants JSON');
    writeFileSync(join(t.root, '.unslop.toml'), 'ignore = [oops\n');
    const broken = await runHook(['hook', 'post-edit', '--host', 'claude'], JSON.stringify(claudeEdit(t.root, 'clean.gd')), t.root);
    assert.deepEqual(pick(broken), [0, '', ''], 'a broken config is for scan to explain, not for the hook to shout about');
    process.env.UNSLOP_HOOK_DEBUG = '1';
    try {
      const loud = await runHook(['hook', 'post-edit', '--host', 'claude'], JSON.stringify(claudeEdit(t.root, 'clean.gd')), t.root);
      assert.equal(loud.code, 0, 'still exit code 0');
      assert.match(loud.err, /^unslop-godot hook: .*unslop\.toml/, 'with UNSLOP_HOOK_DEBUG the reason is said');
    } finally {
      delete process.env.UNSLOP_HOOK_DEBUG;
    }
  } finally {
    t.cleanup();
  }
});

const pick = (r) => [r.code, r.out, r.err];

test('hook session-start: the card as text for Claude Code and as JSON for Cursor; nothing outside a project', async () => {
  const t = project({});
  const nowhere = mkdtempSync(join(tmpdir(), 'unslop-nowhere-'));
  try {
    const claude = await runHook(['hook', 'session-start', '--host', 'claude'], JSON.stringify({ session_id: 's', cwd: t.root, hook_event_name: 'SessionStart', source: 'startup' }), nowhere);
    assert.equal(claude.code, 0);
    assert.match(claude.out, /^\[unslop-godot\] Godot project "fixture": target 4\.2/);
    assert.ok(Buffer.byteLength(claude.out) <= 701, `${Buffer.byteLength(claude.out)} bytes`);
    const cursor = await runHook(['hook', 'session-start', '--host', 'cursor'], JSON.stringify({ session_id: 's', workspace_roots: [t.root] }), nowhere);
    assert.match(JSON.parse(cursor.out).additional_context, /^\[unslop-godot\] Godot project "fixture"/);
    const none = await runHook(['hook', 'session-start', '--host', 'claude'], JSON.stringify({ session_id: 's', cwd: nowhere }), nowhere);
    assert.deepEqual(pick(none), [0, '', '']);
    const noCwd = await runHook(['hook', 'session-start'], '', t.root);
    assert.match(noCwd.out, /^\[unslop-godot\] Godot project "fixture"/, 'without a payload it looks where it was started');
  } finally {
    rmSync(nowhere, { recursive: true, force: true });
    t.cleanup();
  }
});

test('hook: an event it does not know and a host it does not know are refused in plain words', async () => {
  const none = await runHook(['hook'], '', tmpdir());
  assert.equal(none.code, 2);
  assert.match(none.err, /name the event, one of session-start or post-edit/);
  const bad = await runHook(['hook', 'pre-edit'], '', tmpdir());
  assert.equal(bad.code, 2);
  const host = await runHook(['hook', 'post-edit', '--host', 'vim'], '', tmpdir());
  assert.equal(host.code, 2);
  assert.match(host.err, /--host takes claude or cursor, not "vim"/);
});

test('hook: UNSLOP_HOOK_RECORD keeps what the host sent, and only when it is set', async () => {
  const t = project({ 'clean.gd': CLEAN_SCRIPT });
  const folder = join(t.state, 'recorded', 'deeper');
  const body = JSON.stringify(claudeEdit(t.root, 'clean.gd'));
  try {
    await runHook(['hook', 'post-edit', '--host', 'claude'], body, t.root);
    assert.deepEqual(readdirSync(t.state), [], 'without the variable nothing is written');
    process.env.UNSLOP_HOOK_RECORD = folder;
    const r = await runHook(['hook', 'post-edit', '--host', 'claude'], body, t.root);
    assert.deepEqual(pick(r), [0, '', ''], 'recording does not change the answer');
    const files = readdirSync(folder);
    assert.equal(files.length, 1);
    assert.match(files[0], /^\d+-\d+-claude-post-edit\.json$/);
    assert.equal(readFileSync(join(folder, files[0]), 'utf8'), body, 'the payload is kept byte for byte');
    await runHook(['hook', 'post-edit', '--host', 'claude'], '', t.root);
    assert.equal(readdirSync(folder).length, 1, 'an empty call leaves no file');
    process.env.UNSLOP_HOOK_RECORD = join(t.root, 'clean.gd', 'cannot-be-a-folder');
    const blocked = await runHook(['hook', 'post-edit', '--host', 'claude'], body, t.root);
    assert.deepEqual(pick(blocked), [0, '', ''], 'a folder that cannot be made is not the hook\'s problem');
  } finally {
    delete process.env.UNSLOP_HOOK_RECORD;
    t.cleanup();
  }
});

test('help lists the hook command', async () => {
  const help = (await runCli(['--help'])).out;
  assert.match(help, /^ {2}hook <event>/m);
});
