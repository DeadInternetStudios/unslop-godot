// A project.godot that Godot cannot read. The reader names what Godot would refuse, rule P005
// reports the first such line, and while the settings are torn nothing that judges the code by
// them speaks: a script that presses "jump" is not wrong because the input map was cut off.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { lib, runCli } from './helpers.mjs';

const { parseConfig } = await lib('project/godot-config.mjs');
const { openProject } = await lib('project/project.mjs');
const { describeProject } = await lib('version.mjs');

process.env.UNSLOP_NO_STATE = '1';
const roots = [];
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-damaged-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

const problems = (text) => parseConfig(text).problems.map((p) => `${p.kind}@${p.line}`);

const PRESSES_JUMP = 'extends Node\n\nfunc _process(_delta):\n\tif Input.is_action_just_pressed("jump"):\n\t\tprint("jump")\n';
const SCENE = '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n';
const CONFLICT = 'config_version=5\n\n<<<<<<< HEAD\n[application]\nconfig/features=PackedStringArray("4.2")\n=======\n[application]\nconfig/features=PackedStringArray("4.3")\n>>>>>>> feature\n';

test('the reader names each line Godot would refuse, and finds nothing in a file that is whole', () => {
  assert.deepEqual(problems('config_version=5\n<<<<<<< HEAD\n[application]\n=======\n[application]\n>>>>>>> main\n'), ['conflict@2', 'conflict@4', 'conflict@6']);
  assert.deepEqual(problems('config_version=5\n[application\nconfig/name="x"\n'), ['section@2']);
  assert.deepEqual(problems('config_version=5\n[application]\nthis is not a setting\n'), ['line@3'], 'a line with no = and no brackets');
  assert.deepEqual(problems('config_version=5\n[application]\nconfig/features=PackedStringArray("4.2"\n'), ['open@3'], 'the file ends inside a value');
  assert.deepEqual(problems('config_version=5\n[appl\u0000ication]\n'), ['binary@2']);
  assert.deepEqual(problems('config_version=5\r\n[application]\r\nconfig/name="x"\r\n'), [], 'Windows line endings');
  const whole = '; Engine configuration file.\nconfig_version=5\n\n[application] ; the game itself\n\nconfig/name="x"\n\n[input]\n\njump={\n"deadzone": 0.5,\n"events": [Object(InputEventKey,"keycode":32)]\n}\n';
  assert.deepEqual(problems(whole), [], 'a comment after a section, and a value over several lines');
});

test('a stray line costs the next setting, as it does in the engine, and Godot does not refuse the file', async () => {
  const config = parseConfig('config_version=5\n\n[application]\n\nconfig/name="x"\nthe game starts in main.tscn\nrun/main_scene="res://main.tscn"\nconfig/features=PackedStringArray("4.3")\n\n[display]\nwindow/size/viewport_width=640\n');
  assert.equal(config.refusal, null, 'Godot 4.2.2 and 4.7.2 load such a file');
  assert.deepEqual([...config.sections.get('application').keys()], ['config/name', 'thegamestartsinmain.tscnrun/main_scene', 'config/features'], 'run/main_scene is gone, joined to the stray line');
  const swallowed = parseConfig('config_version=5\n[application]\nstray words\n[display]\nwindow/size/viewport_width=640\n');
  assert.deepEqual([...swallowed.sections.keys()], ['application'], 'a header after the stray line is read as more of it, so no [display] section opens');
  const root = project({ 'project.godot': 'config_version=5\n\n[application]\n\nconfig/name="x"\nthe game starts in main.tscn\nrun/main_scene="res://main.tscn"\nconfig/features=PackedStringArray("4.3")\n', 'main.tscn': SCENE, 'player.gd': PRESSES_JUMP });
  const r = await runCli(['scan', root, '--no-color']);
  const ids = [...r.out.matchAll(/^\s+\d+:\d+\s+(?:error|warning|advisory)\s+([A-Z]\d{3})/gm)].map((m) => m[1]).sort();
  assert.deepEqual(ids, ['P003', 'P005', 'R002'], 'the scan agrees with the engine: the main scene and the input map it needs are what the file really holds');
  assert.match(r.out, /P005 {2}Line 6 of project\.godot \(`the game starts in main\.tscn`\) is neither a \[section\] nor a key=value line\. Godot does not stop on it: it reads the line together with the name of the next setting, so that setting is lost and nothing is said\.\n/);
  assert.doesNotMatch(r.out, /Godot cannot open the project/, 'it opens');
});

test('a project.godot with a merge conflict is one error, and the header says what that does to the version', async () => {
  const root = project({ 'project.godot': CONFLICT, 'main.tscn': SCENE, 'player.gd': PRESSES_JUMP });
  const r = await runCli(['scan', root, '--no-color']);
  assert.equal(r.code, 1, r.err);
  assert.match(r.out, /^Checking against Godot \d+\.\d+(?:\.\d+)? \(project\.godot cannot be read, so no version is known: newest facts\)\.$/m, 'the version on one side of the conflict is not the project\u2019s version');
  const ids = [...r.out.matchAll(/^\s+\d+:\d+\s+(?:error|warning|advisory)\s+([A-Z]\d{3})/gm)].map((m) => m[1]);
  assert.deepEqual(ids, ['P005'], 'no main scene and an unknown input action are not claimed while the settings are torn');
  assert.match(r.out, /P005 {2}Line 3 of project\.godot is a merge-conflict marker \(`<<<<<<< HEAD`\)/);
  assert.match(r.out, /what depends on the settings \(input actions, autoloads, the main scene\) may be wrong until the file is fixed/);
});

test('a merge conflict over config_version itself is not read as a Godot 3 project', async () => {
  const both = '<<<<<<< HEAD\nconfig_version=5\n=======\nconfig_version=4\n>>>>>>> other\n\n[application]\nconfig/name="x"\n';
  const root = project({ 'project.godot': both, 'main.tscn': SCENE, 'player.gd': PRESSES_JUMP });
  const r = await runCli(['scan', root, '--no-color']);
  assert.doesNotMatch(r.out, /a Godot 3 project/, 'the side of the conflict that says 4 is not the project\u2019s version: Godot refuses the whole file');
  assert.match(r.out, /project\.godot cannot be read, so no version is known/);
  const described = describeProject(openProject(root));
  assert.equal(described.godot3, false);
  assert.equal(described.declared, null, 'no version is taken from a file Godot refuses');
  assert.equal(described.configVersion, null, 'and no config_version is claimed from it');
  assert.deepEqual(described.features, [], 'and no feature list is published from it');
  assert.match(described.notes.join(' '), /project\.godot cannot be read \(line 1\)/);
  const v = await runCli(['version', '--json', root]);
  assert.equal(JSON.parse(v.out).project.godot3, false, 'version --json does not call it Godot 3 either');
});

test('a project.godot that names no version and cannot be read says that it is why the newest facts are used', async () => {
  const root = project({ 'project.godot': 'config_version=5\n\n[application\nconfig/name="x"\n', 'main.tscn': SCENE, 'player.gd': PRESSES_JUMP });
  const r = await runCli(['scan', root, '--no-color']);
  assert.match(r.out, /^Checking against Godot \d+\.\d+(?:\.\d+)? \(project\.godot cannot be read, so no version is known: newest facts\)\.$/m);
  assert.match(r.out, /P005 {2}Line 3 of project\.godot \(`\[application`\) starts a section and never closes it/);
  assert.deepEqual(describeProject(openProject(root)).notes, ['project.godot cannot be read (line 3), so no Godot version is known. Checking against the newest facts.']);
});

test('a project.godot saved as UTF-16 is named as not being plain text, with no crash', async () => {
  const text = 'config_version=5\n\n[application]\n\nconfig/name="x"\nconfig/features=PackedStringArray("4.3")\n';
  const root = project({ 'main.tscn': SCENE, 'player.gd': PRESSES_JUMP });
  writeFileSync(join(root, 'project.godot'), Buffer.from(`\uFEFF${text}`, 'utf16le'));
  const r = await runCli(['scan', root, '--no-color']);
  assert.doesNotMatch(r.err, /internal error|TypeError|at .*\.mjs/i, r.err);
  assert.match(r.out, /P005 {2}project\.godot has a NUL character at line 1: it is not a plain text file \(a file saved as UTF-16 looks like this\)/);
  assert.doesNotMatch(r.out, /\u0000|\uFFFD/, 'none of the bytes of the file are printed: it is no text, so there is no line to show');
});

test('a project.godot that is whole raises nothing, with the same script and scene', async () => {
  const text = 'config_version=5\n\n[application]\n\nconfig/name="x"\nrun/main_scene="res://main.tscn"\nconfig/features=PackedStringArray("4.3")\n\n[input]\n\njump={\n"deadzone": 0.5,\n"events": []\n}\n';
  const root = project({ 'project.godot': text, 'main.tscn': SCENE, 'player.gd': PRESSES_JUMP });
  const r = await runCli(['scan', root, '--no-color']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.doesNotMatch(r.out, /P005|cannot read/);
});
