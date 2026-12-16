// The skill is what a model reads, so these tests treat SKILL.md and its references as code:
// it has to stay small, name only files that exist, show only commands that run, and send a
// reader only to Godot names that exist.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { projectGodot } from './harness.mjs';
import { ROOT, SKILL, lib, runCli } from './helpers.mjs';

const { Facts } = await lib('facts.mjs');
const { allRules } = await lib('rules/registry.mjs');
const { unknownGodot4Names } = await import('../tools/lib/godot4-names.mjs');

const SKILL_MD = join(SKILL, 'SKILL.md');
const DOMAINS = join(SKILL, 'references', 'domains');
const text = readFileSync(SKILL_MD, 'utf8');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(SKILL, 'facts', 'manifest.json'), 'utf8'));

/** The front matter as `{key: text}`, and the body. Only the shapes this file uses are understood. */
function parse(source) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  assert.ok(m, 'SKILL.md starts with a front matter block');
  const front = {};
  let key = null;
  for (const line of m[1].split('\n')) {
    const top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (top && !/^\s/.test(line)) {
      key = top[1];
      front[key] = /^(>-?|\|-?)$/.test(top[2]) ? '' : top[2];
    } else if (key) {
      front[key] = `${front[key]} ${line.trim()}`.trim();
    }
  }
  return { front, body: m[2] };
}

const { front, body } = parse(text);
const words = (s) => s.split(/\s+/).filter(Boolean).length;
const fenced = (s) => [...s.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
const withoutFences = (s) => s.replace(/```[\s\S]*?```/g, '');

test('the name is the folder name, and the front matter holds only portable keys', () => {
  assert.equal(front.name, 'unslop-godot');
  assert.equal(front.name, basename(SKILL));
  assert.match(front.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  const portable = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
  const stray = Object.keys(front).filter((k) => !portable.has(k));
  assert.deepEqual(stray, [], 'keys that only one tool understands belong in metadata');
});

test('the description leads with the use, fits the limit and says what it will not do', () => {
  assert.ok(front.description.length <= 1024, `the description is ${front.description.length} characters`);
  assert.match(front.description, /^Find and fix the mistakes AI assistants make in Godot code/);
  assert.match(front.description, /Use it (after|when)/);
  assert.match(front.description, /does not write new features/);
  const compatibility = front.metadata.match(/compatibility: (.+)/)?.[1];
  assert.ok(compatibility && compatibility.length <= 500);
  assert.match(compatibility, /Godot 4/);
});

test('the version in the front matter is the package version, and the facts range is the shipped one', () => {
  const metadata = front.metadata;
  assert.match(metadata, new RegExp(`version: "${pkg.version.replace(/\./g, '\\.')}"`));
  const first = manifest.versions[0].id;
  const last = manifest.versions.at(-1).id;
  assert.match(metadata, new RegExp(`facts: "${first.replace(/\./g, '\\.')}-${last.replace(/\./g, '\\.')}"`), 'run the facts build and update metadata.facts');
});

test('a copy of the skill folder on its own, in a folder with a space and a letter with an accent, says which version it is', async () => {
  const home = mkdtempSync(join(tmpdir(), 'unslop alone æ-'));
  try {
    const copy = join(home, 'unslop-godot');
    await cp(SKILL, copy, { recursive: true });
    const context = join(copy, 'scripts', 'lib', 'cli', 'context.mjs');
    assert.ok(existsSync(context), `missing from copied skill: ${context}`);
    const { packageVersion } = await import(pathToFileURL(realpathSync.native(context)).href);
    assert.equal(existsSync(join(copy, 'package.json')), false, 'the skill folder has no package.json: the version has to come from SKILL.md');
    assert.equal(packageVersion(), pkg.version);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('SKILL.md stays under 2,000 words, front matter included', () => {
  assert.ok(words(text) < 2000, `SKILL.md has ${words(text)} words: move detail into references/`);
});

test('the first lines say that it repairs code and does not write features', () => {
  const opening = body.split('\n').filter(Boolean).slice(0, 4).join(' ');
  assert.match(opening, /do not write new features/);
});

test('the steps come in order: version, scan, engine check, review, fix, verify, report', () => {
  const steps = [...body.matchAll(/^## (\d)\. (.+)$/gm)].map((m) => [Number(m[1]), m[2].split(' ')[0]]);
  assert.deepEqual(steps, [[1, 'Pin'], [2, 'Scan'], [3, 'Check'], [4, 'Review'], [5, 'Fix'], [6, 'Verify'], [7, 'Report']]);
});

test('every file and folder SKILL.md names exists, and every reference page is named', () => {
  const named = [...new Set([...text.matchAll(/`(?:<skill folder>\/)?((?:references|scripts|facts)\/[\w./-]*)`/g)].map((m) => m[1]))];
  assert.ok(named.length >= 8, 'the references are listed');
  const missing = named.filter((p) => !existsSync(join(SKILL, p)));
  assert.deepEqual(missing, []);

  const pages = readdirSync(join(SKILL, 'references')).filter((n) => n.endsWith('.md'));
  assert.deepEqual(pages.filter((n) => !text.includes(`references/${n}`)), [], 'a page nobody is sent to');
  const notes = readdirSync(DOMAINS).filter((n) => n.endsWith('.md'));
  assert.deepEqual(notes.filter((n) => !text.includes(`\`${n}\``)), [], 'a domain note that SKILL.md does not list');
  const inTheUsersProject = ['AGENTS.md'];
  const listed = [...text.matchAll(/`([\w-]+\.md)`/g)].map((m) => m[1]).filter((n) => !pages.includes(n) && !inTheUsersProject.includes(n));
  assert.deepEqual(listed.filter((n) => !notes.includes(n)), [], 'SKILL.md lists a note that is not there');
});

test('every command and option the skill shows is one the command line has', async () => {
  const help = (await runCli(['--help'])).out;
  const commands = new Set([...help.matchAll(/^ {2}(\w+)(?: |$)/gm)].map((m) => m[1]));
  for (const name of ['scan', 'check', 'fix', 'report', 'backup', 'restore', 'rules', 'explain', 'lookup', 'version']) assert.ok(commands.has(name), `help lists ${name}`);
  const used = [...text.matchAll(/\bunslop (\w+)/g)].map((m) => m[1]);
  assert.ok(used.length > 10);
  assert.deepEqual([...new Set(used)].filter((c) => !commands.has(c)), [], 'SKILL.md uses a command that does not exist');
  const options = [...new Set([...withoutFences(text), ...fenced(text)].join('\n').match(/--[a-z][a-z-]+/g) ?? [])];
  assert.deepEqual(options.filter((o) => !help.includes(o)), [], 'SKILL.md shows an option the help does not list');
});

test('the commands the skill shows run against a project', async () => {
  const root = mkdtempSync(join(tmpdir(), 'unslop-skill-'));
  try {
    mkdirSync(join(root, 'scripts'), { recursive: true });
    writeFileSync(join(root, 'project.godot'), projectGodot('4.3'));
    // The skill shows paths from the project folder, so the scripts are in a folder, as a game keeps them.
    writeFileSync(join(root, 'scripts', 'player.gd'), 'extends KinematicBody2D\n\nvar velocity = Vector2.ZERO\n\nfunc _physics_process(delta):\n\tvelocity = move_and_slide(velocity)\n');
    writeFileSync(join(root, 'scripts', 'enemy.gd'), 'extends Node2D\n\nfunc _process(delta):\n\tposition.x += 2\n');

    const inline = [...text.matchAll(/`(unslop [^`]+)`/g)].map((m) => m[1]);
    // A line in a block may end with a comment that says which step it is.
    const lines = [...fenced(text).flatMap((block) => block.split('\n')).map((l) => l.trim().replace(/\s+#.*$/, '')).filter((l) => l.startsWith('unslop ')), ...inline];
    assert.ok(lines.length >= 12, `found ${lines.length} commands`);
    const ran = [];
    for (const line of lines) {
      if (line.includes('<')) continue; // a placeholder: `explain <ID>`, `restore <stamp>`
      const argv = line.split(/\s+/).slice(1);
      if (['check', 'probe', 'mcp'].includes(argv[0])) continue; // the first two start a real Godot, the third waits for a client
      if (argv[0] === 'fix' && !argv.includes('--dry-run')) argv.push('--dry-run'); // nothing is written by a test
      const { code, out, err } = await runCli(argv, { cwd: root });
      assert.notEqual(code, 2, `${line} failed: ${(err || out).split('\n')[0]}`);
      assert.doesNotMatch(err, /unknown (option|command)/, line);
      ran.push(argv[0]);
    }
    for (const needed of ['version', 'scan', 'upgrade', 'fix', 'lookup', 'restore', 'report', 'init', 'doctor', 'facts']) assert.ok(ran.includes(needed), `${needed} was not run`);
    const explained = await runCli(['explain', 'V014'], { cwd: root });
    assert.equal(explained.code, 0, 'the rule that SKILL.md uses as its example exists');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ----- the notes ------------------------------------------------------------------------------

const facts = Facts.load();
const notes = readdirSync(DOMAINS).filter((n) => n.endsWith('.md')).sort();

// Names a note may use that are not in the class reference. Every one is here on purpose.
const ALLOWED = new Set([
  // Godot 3 names, mentioned so the reader knows to replace them
  'Camera2D.current', 'smoothing_enabled', 'hint_color', 'SCREEN_TEXTURE', 'WORLD_MATRIX', 'CAMERA_MATRIX',
  'interpolate_property', 'get_network_master', 'is_network_master',
  // shader words, project settings, input actions, argument names and warning codes
  'source_color', 'hint_screen_texture', 'MODEL_MATRIX', 'INV_VIEW_MATRIX',
  'canvas_items', 'canvas_textures', 'default_texture_filter', 'rendering_method', 'emulate_mouse_from_touch',
  'ui_left', 'ui_accept', 'any_peer', 'anim_name', 'safe_velocity', 'process_always', 'MISSING_TOOL', '@Enemy',
  // names that stand for the reader's own code
  'Hurtbox', 'HealthComponent', 'snake_case', 'PascalCase', 'CONSTANT_CASE', 'health_changed', 'State', 'StateMachine',
  'IDLE', 'RUN', 'JUMP', 'some_variable', 'Player', 'GameManager', 'EnemyManager', 'UIManager', 'AudioManager', 'TODO',
  'give_all_items', 'max_health', 'Enemy', 'die', 'heavy', 'heavy_function', 'turn_speed', 'EnemyStats', 'BulletScene',
  'State.IDLE',
]);

test('there is a note for each area, and each is short and says when to read it', () => {
  assert.ok(notes.length >= 19, `${notes.length} notes`);
  for (const n of notes) {
    const note = readFileSync(join(DOMAINS, n), 'utf8');
    assert.match(note, /^# \S/, `${n} starts with a title`);
    assert.match(note.split('\n').slice(0, 4).join('\n'), /^Read this when /m, `${n} says when to read it`);
    assert.ok(words(note) <= 650, `${n} has ${words(note)} words`);
  }
});

test('every Godot name a note puts in backticks exists in Godot 4', () => {
  const problems = notes.flatMap((n) => unknownGodot4Names(facts, withoutFences(readFileSync(join(DOMAINS, n), 'utf8')), n, ALLOWED));
  assert.deepEqual(problems, []);
});

test('every rule id the notes and references mention is a rule the tool has', () => {
  // The review checklist's generated block names the rules that nothing scans for, on purpose.
  const generated = /<!-- unscanned:start -->[\s\S]*?<!-- unscanned:end -->/;
  const ids = new Set(allRules().map((r) => r.id));
  const dirs = [join(SKILL, 'references'), DOMAINS];
  const files = dirs.flatMap((d) => readdirSync(d).filter((n) => n.endsWith('.md') && n !== 'slop-catalog.md').map((n) => join(d, n)));
  const unknown = [];
  for (const f of files) {
    for (const [id] of readFileSync(f, 'utf8').replace(generated, '').matchAll(/\b[A-Z]\d{3}\b/g)) if (!ids.has(id)) unknown.push(`${basename(f)}: ${id}`);
  }
  assert.deepEqual(unknown, []);
});

test('the other pages SKILL.md sends the reader to are not empty', () => {
  for (const f of ['engine-oracle.md', 'no-shell-mode.md', 'review-checklist.md', 'false-positives.md', 'version-cheatsheet.md']) {
    const page = readFileSync(join(SKILL, 'references', f), 'utf8');
    assert.ok(words(page) > 150, `${f} is too short to help`);
  }
  for (const f of ['engine-oracle.md', 'no-shell-mode.md']) {
    assert.doesNotMatch(readFileSync(join(SKILL, 'references', f), 'utf8'), /\b(TODO|FIXME|XXX)\b/, `${f} has a leftover`);
  }
  assert.match(readFileSync(join(SKILL, 'references', 'no-shell-mode.md'), 'utf8'), /Godot 3 projects/);
});
