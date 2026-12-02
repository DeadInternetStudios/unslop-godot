// A project that turns on a plugin whose folder is not in the repository (a clone can lack its addons)
// has classes the scan cannot see. A class that is "not in Godot or in this project" may come from there,
// so the finding says that and is advice, not an error. A plugin that is present changes nothing.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { lib, runCli } from './helpers.mjs';

const { readProject } = await lib('project/godot-config.mjs');
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const config = (plugins) => `config_version=5

[application]

config/name="plugins"
config/features=PackedStringArray("4.3")

[editor_plugins]

enabled=PackedStringArray(${plugins.map((p) => `"${p}"`).join(', ')})
`;

function project(plugins, files) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-plugins-'));
  dirs.push(root);
  writeFileSync(join(root, 'project.godot'), plugins ? config(plugins) : config([]).replace(/\n\[editor_plugins\][\s\S]*$/, '\n'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

const scan = async (root) => JSON.parse((await runCli(['scan', root, '--json'])).out).findings;
const a001 = (findings) => findings.filter((f) => f.rule === 'A001');

const SCRIPT = `extends Node

var runner: GutRunner

func _ready() -> void:
\tDialogic.start("intro")
`;

test('project.godot lists the plugins it turns on, in order, however the array is laid out', () => {
  assert.deepEqual(readProject(config(['res://addons/a/plugin.cfg', 'res://addons/b/plugin.cfg'])).editorPlugins.map((p) => p.path), ['res://addons/a/plugin.cfg', 'res://addons/b/plugin.cfg']);
  const spread = 'config_version=5\n\n[editor_plugins]\n\nenabled=PackedStringArray("res://addons/a/plugin.cfg",\n"res://addons/b/plugin.cfg")\n';
  assert.deepEqual(readProject(spread).editorPlugins.map((p) => p.path), ['res://addons/a/plugin.cfg', 'res://addons/b/plugin.cfg']);
  assert.deepEqual(readProject('config_version=5\n\n[application]\n\nconfig/name="x"\n').editorPlugins, []);
  assert.deepEqual(readProject('config_version=5\n\n[editor_plugins]\n\nenabled=PackedStringArray()\n').editorPlugins, []);
});

test('a class from a plugin that is not in the folder is advice that names the plugin', async () => {
  const found = a001(await scan(project(['res://addons/gut/plugin.cfg'], { 'main.gd': SCRIPT })));
  assert.equal(found.length, 2);
  for (const f of found) {
    assert.equal(f.severity, 'advisory');
    assert.equal(f.confidence, 'judgment');
    assert.match(f.message, /The project turns on the plugin `gut`, and its folder `res:\/\/addons\/gut` is not in the project/);
    assert.equal(f.fix.tier, 'manual', 'there is nothing to rewrite: the plugin has to be put back');
    assert.match(f.fix.recipe, /Put the plugin back/);
    assert.deepEqual(f.version_context.plugins, ['res://addons/gut']);
  }
  assert.match(found[0].message, /`GutRunner` may come from there/);
  assert.match(found[1].message, /`Dialogic` may come from there/);
});

test('only the plugins that are missing are named, and with several the message counts them', async () => {
  const files = { 'main.gd': SCRIPT, 'addons/here/plugin.cfg': '[plugin]\nname="Here"\nscript="p.gd"\n' };
  const one = a001(await scan(project(['res://addons/here/plugin.cfg', 'res://addons/gone/plugin.cfg'], files)));
  assert.match(one[0].message, /the plugin `gone`, and its folder `res:\/\/addons\/gone` is not/);
  assert.doesNotMatch(one[0].message, /`here`/);
  const two = a001(await scan(project(['res://addons/gut/plugin.cfg', 'res://addons/dialogic/plugin.cfg'], { 'main.gd': SCRIPT })));
  assert.match(two[0].message, /2 plugins \(`gut`, `dialogic`\), and their folders are not in the project/);
});

test('a plugin that is in the folder changes nothing: its classes are known and a typo is still an error', async () => {
  const addon = {
    'addons/gut/plugin.cfg': '[plugin]\nname="Gut"\nscript="plugin.gd"\n',
    'addons/gut/runner.gd': 'class_name GutRunner\nextends Node\n\nfunc run() -> void:\n\tpass\n',
  };
  const text = 'extends Node\n\nvar runner: GutRunner\nvar typo: GutRunnr\n';
  const found = a001(await scan(project(['res://addons/gut/plugin.cfg'], { ...addon, 'main.gd': text })));
  assert.equal(found.length, 1);
  assert.match(found[0].message, /`GutRunnr` is not a class/);
  assert.equal(found[0].severity, 'error');
  assert.doesNotMatch(found[0].message, /plugin/);
});

test('without plugins the finding is the plain error it was', async () => {
  const found = a001(await scan(project(null, { 'main.gd': SCRIPT })));
  assert.equal(found.length, 2);
  for (const f of found) {
    assert.equal(f.severity, 'error');
    assert.doesNotMatch(f.message, /plugin/);
  }
});

test('a function nobody declared is still an error when a plugin is missing: only a class name can come from a plugin', async () => {
  const text = 'extends Node\n\nfunc _ready() -> void:\n\tstart_the_game()\n';
  const found = a001(await scan(project(['res://addons/gut/plugin.cfg'], { 'main.gd': text })));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
  assert.doesNotMatch(found[0].message, /plugin/);
});

test('a name that only Godot 3 had is still a Godot 3 error when a plugin is missing', async () => {
  const text = 'extends KinematicBody2D\n\nfunc _physics_process(delta):\n\tmove_and_slide(Vector2.ZERO)\n';
  const found = await scan(project(['res://addons/gut/plugin.cfg'], { 'main.gd': text }));
  const godot3 = found.find((f) => f.rule === 'V013' || f.rule === 'V001' || f.rule === 'V002');
  assert.ok(godot3, `expected a Godot 3 finding, got ${found.map((f) => f.rule).join(', ')}`);
  assert.equal(godot3.severity, 'error');
});

test('a plugin entry that is not a file under addons/ of the project is left alone', async () => {
  const found = a001(await scan(project(['plugin.cfg', 'user://plugin.cfg', 'res://other/plugin.cfg', 'res://addons/plugin.cfg'], { 'main.gd': SCRIPT })));
  assert.equal(found.length, 2);
  for (const f of found) {
    assert.equal(f.severity, 'error');
    assert.doesNotMatch(f.message, /plugin/);
  }
});
