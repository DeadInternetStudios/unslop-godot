// `check`: what the engine prints, read in this tool's terms. No real engine runs here: the tests
// use a stand-in executable (helpers.fakeGodot) and canned output.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeGodot, lib, runCli } from './helpers.mjs';

await lib('rules/index.mjs');
const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
const { checkProject, engineSilent, filesToCheck, summarize } = await lib('engine/check.mjs');
const { classifyMessage, knownAt } = await lib('engine/messages.mjs');
const { mergeOverride, strictEntries } = await lib('engine/override.mjs');
const { parseOracleOutput } = await lib('engine/oracle.mjs');
const { Facts } = await lib('facts.mjs');

const posix = process.platform !== 'win32';
const dirs = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

function temp(prefix = 'unslop-check-') {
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

function treeHash(root) {
  const hash = createHash('sha1');
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name === '.unslop') continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p); else hash.update(`${p}\0${readFileSync(p)}\n`);
    }
  };
  walk(root);
  return hash.digest('hex');
}

const BIN = { path: '/engines/4.2.2', version: '4.2.2', channel: 'stable' };

test('an engine message maps to the rule that explains it', () => {
  const facts = Facts.load({ target: '4.2' });
  const rule = (m) => classifyMessage(m, { facts }).rule;
  assert.equal(rule('Cannot infer the type of "x" variable because the value doesn\'t have a set type.'), 'T001');
  assert.equal(rule('Mixed use of tabs and spaces for indentation.'), 'T013');
  assert.equal(rule('Used space character for indentation instead of tab as used before in the file.'), 'T013');
  assert.equal(rule('Used tab character for indentation instead of space as used before in the file.'), 'T013');
  assert.equal(rule('The function signature doesn\'t match the parent. Parent signature is "_process(delta: float) -> void".'), 'T012');
  assert.equal(rule('Identifier "KinematicBody2D" not declared in the current scope.'), 'V001');
  const inBody = (m) => classifyMessage(m, { facts, resolveBase: () => 'CharacterBody2D' }).rule;
  assert.equal(inBody('Function "get_gravity()" not found in base self.'), 'V010', 'added in 4.3, the project is 4.2');
  assert.equal(inBody('Function "frobnicate()" not found in base self.'), 'A001');
  assert.equal(inBody('Function "get_global_position()" not found in base Node2D.'), null, 'the facts have it, so the engine and the facts disagree and no rule is blamed');
  assert.equal(rule('Function "move_and_slide_with_snap()" not found in base self.'), 'V003');
  assert.equal(rule('Resource file not found: res://missing.png (expected type: Texture2D)'), 'F002');
  assert.equal(rule('The default value is using "$" which won\'t return nodes in the scene tree before "_ready()" is called. Use the "@onready" annotation to solve this.'), 'T003', '4.2 and 4.4 say "is using"');
  assert.equal(rule('The default value uses "$" which won\'t return nodes in the scene tree before "_ready()" is called. Use the "@onready" annotation to solve this.'), 'T003', '4.6 and later say "uses"');
  assert.equal(rule('Static function "frobnicate()" not found in base "GDScriptNativeClass".'), 'A001', 'the base class is in quotes');
  assert.equal(rule('Static function "frobnicate()" not found in base "res://base.gd".'), 'A001');
  assert.equal(rule('something the table has never heard of'), null);
});

test('a message that names a type nobody knows is left unmapped, not called an unknown member', () => {
  const facts = Facts.load({ target: '4.2' });
  assert.equal(classifyMessage('Could not find type "Frobnicator" in the current scope.', { facts }).rule, null);
});

test('a rule this tool does not have yet is never named', () => {
  const facts = Facts.load({ target: '4.2' });
  const patterns = [{ re: /^The engine says something new/, rule: 'Z999' }];
  assert.equal(classifyMessage('The engine says something new.', { facts, patterns }).rule, null);
  assert.equal(classifyMessage('The method "get_node()" overrides a method from native class "Node".', { facts }).rule, 'T019', 'a rule it has is named');
});

test('knownAt tells a class, a member and a global function apart by version', () => {
  const facts = Facts.load({ target: '4.7' });
  const v40 = Facts.load({ target: '4.0' }).index;
  assert.equal(knownAt(facts, 'Node2D', v40), true);
  assert.equal(knownAt(facts, 'get_gravity', v40, { base: 'CharacterBody2D' }), false);
  assert.equal(knownAt(facts, 'get_gravity', facts.index, { base: 'CharacterBody2D' }), true);
  assert.equal(knownAt(facts, 'get_gravity', v40), true, 'without a class, any class with the name counts (Area2D has a gravity property)');
  assert.equal(knownAt(facts, 'clamp', v40), true);
  assert.equal(knownAt(facts, 'definitely_not_a_name', facts.index), false);
});

test('strict mode lists only the warnings the version has', () => {
  const names = (v) => strictEntries(v).map((e) => e.name);
  assert.ok(names('4.2').includes('UNSAFE_PROPERTY_ACCESS'));
  assert.ok(!names('4.2').includes('MISSING_AWAIT'), 'missing_await arrived in 4.6');
  assert.ok(!names('4.2').includes('CONFUSABLE_TEMPORARY_MODIFICATION'), 'arrived in 4.7');
  assert.ok(names('4.7').includes('MISSING_AWAIT') && names('4.7').includes('CONFUSABLE_TEMPORARY_MODIFICATION'));
  assert.equal(strictEntries('4.2')[0].key, 'gdscript/warnings/unsafe_property_access');
});

test('an override.cfg is merged, never replaced', () => {
  const entries = [{ key: 'gdscript/warnings/unsafe_property_access', level: 'warn' }, { key: 'gdscript/warnings/unsafe_method_access', level: 'warn' }];
  assert.equal(mergeOverride('', entries), '[debug]\n\ngdscript/warnings/unsafe_property_access=1\ngdscript/warnings/unsafe_method_access=1\n');

  const mine = '[display]\n\nwindow/size/viewport_width=640\n\n[debug]\n\ngdscript/warnings/unsafe_property_access=0\nsettings/stdout/print_fps=true\n\n[rendering]\n\nquality=1\n';
  const merged = mergeOverride(mine, entries);
  assert.match(merged, /window\/size\/viewport_width=640/);
  assert.match(merged, /gdscript\/warnings\/unsafe_property_access=0\n/, 'a key the owner set stays as the owner set it');
  assert.equal(merged.match(/unsafe_property_access/g).length, 1);
  assert.match(merged, /gdscript\/warnings\/unsafe_method_access=1/);
  assert.ok(merged.indexOf('unsafe_method_access') < merged.indexOf('[rendering]'), 'new keys go into the [debug] section');
  assert.equal(merged.match(/\[debug\]/g).length, 1);
  assert.match(merged, /\n\n\[rendering\]/, 'the blank line before the next section stays');
});

test('an override.cfg with no [debug] section gets one', () => {
  const merged = mergeOverride('[display]\nwindow/size/viewport_width=640\n', [{ key: 'gdscript/warnings/x', level: 'error' }]);
  assert.equal(merged, '[display]\nwindow/size/viewport_width=640\n\n[debug]\n\ngdscript/warnings/x=2\n');
});

const RAW = `@@UNSLOP_FILE@@ res://a.gd
SCRIPT ERROR: Parse Error: Cannot infer the type of "t" variable because the value doesn't have a set type.
          at: GDScript::reload (res://a.gd:3)
ERROR: Failed to load script "res://a.gd" with error "Parse error".
   at: load (modules/gdscript/gdscript_resource_format.cpp:46)
@@UNSLOP_UNLOADED@@ res://a.gd
@@UNSLOP_FILE@@ res://b.gd
SCRIPT WARNING: The local variable "n" is declared but never used in the block.
          at: GDScript::reload (res://b.gd:9)
@@UNSLOP_FILE@@ res://hud.tscn
ERROR: Resource file not found: res://missing.png (expected type: Texture2D)
   at: _load (core/io/resource_loader.cpp:306)
WARNING: Parent path './Ghost' for node 'Child' has vanished when instantiating: 'Ghost'.
     at: instantiate (scene/resources/packed_scene.cpp:204)
@@UNSLOP_UNBUILT@@ res://hud.tscn
@@UNSLOP_DONE@@
ERROR: 12 resources still in use at exit (run with --verbose for details).
   at: clear (core/io/resource.cpp:726)
`;

test('what the engine prints is read per file, and the noise is dropped', () => {
  const r = parseOracleOutput(RAW);
  assert.deepEqual(r.errors.map((e) => `${e.file}:${e.line}`), ['a.gd:3']);
  assert.deepEqual(r.warnings.map((e) => `${e.file}:${e.line}`), ['b.gd:9']);
  assert.deepEqual(r.problems.map((p) => [p.file, p.level]), [['hud.tscn', 'error'], ['hud.tscn', 'warning']]);
  assert.match(r.problems[0].message, /^Resource file not found: res:\/\/missing\.png/);
  assert.match(r.problems[1].message, /^Parent path '\.\/Ghost' for node 'Child' has vanished/);
  assert.match(r.problems[1].where, /packed_scene\.cpp:204/);
  assert.deepEqual(r.checked, ['a.gd', 'b.gd', 'hud.tscn']);
  assert.deepEqual(r.unloaded, ['a.gd']);
  assert.deepEqual(r.unbuilt, ['hud.tscn']);
  assert.equal(r.finished, true);
});

test('an output that stops before it is done says so', () => {
  const r = parseOracleOutput('@@UNSLOP_FILE@@ res://a.gd\n@@UNSLOP_FILE@@ res://b.gd\n');
  assert.equal(r.finished, false);
  assert.deepEqual(r.checked, ['a.gd', 'b.gd']);
});

const SCRIPT_T001 = 'extends Node\nfunc f(data):\n\tvar x := data.value\n\treturn x\n';

function asker(output) {
  return async (_root, files, opts) => ({ ...parseOracleOutput(output), ms: 7, requestedFiles: files, opts });
}

test('the files to check are the project\'s own scripts and scenes, not addons', () => {
  const root = project({ 'a.gd': 'extends Node\n', 'main.tscn': '[gd_scene format=3]\n', 'addons/x/p.gd': 'extends Node\n' });
  const want = filesToCheck(openProject(root));
  assert.deepEqual(want.files.sort(), ['a.gd', 'main.tscn']);
  assert.equal(want.scripts, 1);
  assert.equal(want.scenes, 1);
  assert.deepEqual(filesToCheck(openProject(root), { only: ['a.gd', 'nope.gd'] }).unknown, ['nope.gd']);
});

test('an engine error on a line the scan also reports is tied to the scan\'s rule', async () => {
  const root = project({ 'a.gd': SCRIPT_T001 });
  const p = openProject(root);
  const scan = scanProject(p);
  assert.equal(scan.findings[0].id, 'T001');
  const out = `@@UNSLOP_FILE@@ res://a.gd\nSCRIPT ERROR: Parse Error: Cannot infer the type of "x" variable because the value doesn't have a set type.\n          at: GDScript::reload (res://a.gd:3)\n@@UNSLOP_UNLOADED@@ res://a.gd\n@@UNSLOP_DONE@@\n`;
  const check = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(out) });
  assert.equal(check.findings.length, 1);
  assert.deepEqual(check.findings[0].explainedBy, ['T001']);
  assert.equal(check.findings[0].rule, 'T001');
  assert.equal(check.complete, true);
  assert.deepEqual(summarize(check), { errors: 1, warnings: 0, onlyEngine: 0 });
});

test('Godot 4.3 can report a legacy keyword on the previous line of code', async () => {
  const unexpected = 'Unexpected "Identifier" in class body.';
  const check = async (declaration, { version = '4.3', message = unexpected, first = false } = {}) => {
    const header = first ? '' : 'extends Node\nsignal died\n';
    const root = project({ 'a.gd': `${header}\n# Speed\n${declaration}\n` });
    const p = openProject(root);
    const out = `@@UNSLOP_FILE@@ res://a.gd\nSCRIPT ERROR: Parse Error: ${message}\n          at: GDScript::reload (res://a.gd:${first ? 0 : 2})\n@@UNSLOP_DONE@@\n`;
    return checkProject(p, { binary: { ...BIN, version }, scan: scanProject(p), ask: asker(out) });
  };
  for (const statement of ['export var speed = 5', 'onready var speed = 5', 'tool']) {
    const result = await check(statement);
    assert.deepEqual(result.findings[0].explainedBy, ['V002'], statement);
    assert.equal(result.findings[0].line, 5);
    assert.equal(summarize(result).onlyEngine, 0);
  }
  const first = await check('tool\nexport var speed = 5', { first: true });
  assert.equal(first.findings[0].line, 3, 'line zero means the first statement');
  assert.deepEqual(first.findings[0].explainedBy, ['V002']);
  const old = 'export var speed = 5';
  for (const result of [
    await check(old, { version: '4.2.2' }),
    await check(old, { message: 'Unexpected "Indent" in class body.' }),
    await check(`oops()\n${old}`),
    await check('var speed = 5 setget set_speed'),
  ]) {
    assert.equal(summarize(result).onlyEngine, 1);
    assert.equal(result.findings[0].line, 2);
  }
});

test('an indentation error the engine puts on the line before is still tied to the scan\'s T013', async () => {
  const root = project({ 'a.gd': 'extends Node\n\n\nfunc _ready() -> void:\n\tvar x := 1\n    var y := 2\n' });
  const p = openProject(root);
  const scan = scanProject(p);
  assert.deepEqual(scan.findings.map((f) => `${f.id}:${f.line}`), ['T013:6']);
  const say = (message, line) => `@@UNSLOP_FILE@@ res://a.gd\nSCRIPT ERROR: Parse Error: ${message}\n          at: GDScript::reload (res://a.gd:${line})\n@@UNSLOP_UNLOADED@@ res://a.gd\n@@UNSLOP_DONE@@\n`;
  const indent = 'Used space character for indentation instead of tab as used before in the file.';
  for (const line of [5, 6]) {
    const check = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(say(indent, line)) });
    assert.deepEqual(check.findings[0].explainedBy, ['T013'], `engine line ${line}`);
    assert.equal(summarize(check).onlyEngine, 0);
  }
  const far = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(say(indent, 4)) });
  assert.deepEqual(far.findings[0].explainedBy, [], 'two lines early is not the scan\'s line');
  const other = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(say('Expected end of statement after expression, found "Identifier" instead.', 5)) });
  assert.deepEqual(other.findings[0].explainedBy, [], 'another message on the line before is a different fault');
});

test('an indentation error named before a blank line or a comment is tied to the scan\'s T013 on the next line with code', async () => {
  const root = project({ 'a.gd': 'extends Node\n\n\nfunc _ready() -> void:\n\tvar x := 1\n\n\t# note\n    var y := 2\n\tvar z := 3\n' });
  const p = openProject(root);
  const scan = scanProject(p);
  assert.deepEqual(scan.findings.map((f) => `${f.id}:${f.line}`), ['T013:8']);
  const say = (message, line) => `@@UNSLOP_FILE@@ res://a.gd\nSCRIPT ERROR: Parse Error: ${message}\n          at: GDScript::reload (res://a.gd:${line})\n@@UNSLOP_UNLOADED@@ res://a.gd\n@@UNSLOP_DONE@@\n`;
  const mixed = 'Mixed use of tabs and spaces for indentation.';
  for (const line of [5, 6, 7, 8]) {
    const check = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(say(mixed, line)) });
    assert.deepEqual(check.findings[0].explainedBy, ['T013'], `engine line ${line}`);
  }
  for (const line of [4, 9]) {
    const check = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(say(mixed, line)) });
    assert.deepEqual(check.findings[0].explainedBy, [], `engine line ${line} is not on the way to the fault`);
  }
});

test('an indentation message that is early takes the indentation finding below it and no other finding', async () => {
  const root = project({ 'a.gd': 'extends Node2D\n\n\nfunc _process(_delta: float) -> void:\n\tposition.x += 2\n    var k = KinematicBody2D.new()\n' });
  const p = openProject(root);
  const scan = scanProject(p);
  const ids = (line) => scan.findings.filter((f) => f.line === line).map((f) => f.id).sort();
  assert.deepEqual(ids(5), ['D001'], 'a finding of another rule on the line the engine names');
  assert.deepEqual(ids(6), ['T013', 'V001'], 'the indentation finding on the next line, with another rule\'s finding beside it');
  const out = '@@UNSLOP_FILE@@ res://a.gd\nSCRIPT ERROR: Parse Error: Used space character for indentation instead of tab as used before in the file.\n          at: GDScript::reload (res://a.gd:5)\n@@UNSLOP_UNLOADED@@ res://a.gd\n@@UNSLOP_DONE@@\n';
  const check = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(out) });
  assert.deepEqual(check.findings[0].explainedBy.sort(), ['D001', 'T013'], 'V001 on the next line is not what the message is about');
});

test('an error only the engine saw is kept, and the scan\'s errors the engine did not mention are listed apart', async () => {
  const root = project({ 'a.gd': 'extends Node2D\nfunc f():\n\tvar k = KinematicBody2D.new()\n\tfoo bar\n' });
  const p = openProject(root);
  const scan = scanProject(p);
  const out = `@@UNSLOP_FILE@@ res://a.gd\nSCRIPT ERROR: Parse Error: Expected end of statement after expression, found "Identifier" instead.\n          at: GDScript::reload (res://a.gd:4)\n@@UNSLOP_UNLOADED@@ res://a.gd\n@@UNSLOP_DONE@@\n`;
  const check = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(out) });
  const only = check.findings.find((f) => f.line === 4);
  assert.deepEqual(only.explainedBy, []);
  assert.equal(only.rule, null);
  assert.equal(summarize(check).onlyEngine, 1);
  const silent = engineSilent(check, scan);
  assert.ok(silent.some((f) => f.id === 'V001'), 'the scan flagged KinematicBody2D, the engine did not');
});

test('engine messages with no line are tied to the rule that says the same: a shader that does not compile, a file a scene names that is not there, a missing parent', async () => {
  const scene = '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://gone.gd" id="1_gone"]\n\n[node name="Main" type="Node2D"]\nscript = ExtResource("1_gone")\n\n[node name="Child" type="Node2D" parent="Ghost"]\n';
  const root = project({ 'main.tscn': scene, 'tint.gdshader': 'shader_type canvas_item;\nuniform vec4 c : hint_color = vec4(1.0);\nvoid fragment() { COLOR = c; }\n' });
  const p = openProject(root);
  const scan = scanProject(p);
  assert.deepEqual(['F001', 'F002', 'V007'].filter((id) => !scan.findings.some((f) => f.id === id)), [], 'the scan finds all three');
  const out = [
    '@@UNSLOP_FILE@@ res://main.tscn',
    'ERROR: Shader compilation failed.',
    '   at: set_code (servers/rendering/shader_language.cpp:1)',
    "ERROR: Failed loading resource: res://gone.gd. Make sure resources have been imported by opening the project in the editor at least once.",
    '   at: _load (core/io/resource_loader.cpp:1)',
    "WARNING: Parent path './Ghost' for node 'Child' has vanished when instantiating: 'Ghost'.",
    '   at: instantiate (scene/resources/packed_scene.cpp:204)',
    "ERROR: Something no rule knows about.",
    '   at: x (core/x.cpp:1)',
    '@@UNSLOP_DONE@@',
    '',
  ].join('\n');
  const check = await checkProject(p, { binary: BIN, relation: 'same', scan, ask: asker(out) });
  const by = (re) => check.findings.find((f) => re.test(f.message));
  assert.deepEqual(by(/^Shader compilation failed/).explainedBy, ['V007']);
  assert.deepEqual(by(/^Failed loading resource: res:\/\/gone\.gd/).explainedBy, ['F002']);
  assert.deepEqual(by(/^Parent path/).explainedBy, ['F001']);
  assert.deepEqual(by(/^Something no rule knows about/).explainedBy, []);
  assert.deepEqual(summarize(check), { errors: 3, warnings: 1, onlyEngine: 1 });
});

test('a shader message with no shader rule behind it stays the engine\'s alone', async () => {
  const root = project({ 'main.tscn': '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n' });
  const p = openProject(root);
  const out = '@@UNSLOP_FILE@@ res://main.tscn\nERROR: Shader compilation failed.\n   at: set_code (servers/rendering/shader_language.cpp:1)\n@@UNSLOP_DONE@@\n';
  const check = await checkProject(p, { binary: BIN, relation: 'same', scan: scanProject(p), ask: asker(out) });
  assert.deepEqual(check.findings[0].explainedBy, []);
});

test('a file the engine could not load with no message of its own is still reported', async () => {
  const root = project({ 'a.gd': 'extends Node\n' });
  const out = '@@UNSLOP_FILE@@ res://a.gd\n@@UNSLOP_UNLOADED@@ res://a.gd\n@@UNSLOP_DONE@@\n';
  const check = await checkProject(openProject(root), { binary: BIN, relation: 'same', ask: asker(out) });
  assert.equal(check.findings.length, 1);
  assert.match(check.findings[0].message, /could not load this file/);
});

test('an older binary does not get to reject what the project\'s version has', async () => {
  const root = project({ 'a.gd': 'extends CharacterBody2D\nfunc f():\n\tvelocity += get_gravity()\n' }, '"4.3"');
  const out = `@@UNSLOP_FILE@@ res://a.gd\nSCRIPT ERROR: Parse Error: Function "get_gravity()" not found in base self.\n          at: GDScript::reload (res://a.gd:3)\n@@UNSLOP_UNLOADED@@ res://a.gd\n@@UNSLOP_DONE@@\n`;
  const check = await checkProject(openProject(root), { binary: { ...BIN, version: '4.2.2' }, relation: 'older', ask: asker(out) });
  assert.equal(check.findings.filter((f) => f.level === 'error' && f.line === 3).length, 0);
  assert.match(check.suppressed[0].reason, /get_gravity exists in Godot 4\.3 but not in the older binary \(4\.2\.2\)/);
  assert.match(check.notes[0], /older than the project/);
});

test('a newer binary says why the scan, not the engine, judges the API', async () => {
  const root = project({ 'a.gd': 'extends Node\n' });
  const check = await checkProject(openProject(root), { binary: { ...BIN, version: '4.7.2' }, relation: 'newer', ask: asker('@@UNSLOP_FILE@@ res://a.gd\n@@UNSLOP_DONE@@\n') });
  assert.match(check.notes[0], /newer than the project/);
});

test('a run that did not finish says how far it got', async () => {
  const root = project({ 'a.gd': 'extends Node\n', 'b.gd': 'extends Node\n' });
  const ask = async () => ({ ...parseOracleOutput('@@UNSLOP_FILE@@ res://a.gd\n'), timedOut: true, ms: 5000 });
  const check = await checkProject(openProject(root), { binary: BIN, relation: 'same', ask, timeoutMs: 5000 });
  assert.equal(check.complete, false);
  assert.equal(check.timedOut, true);
  assert.match(check.notes.join(' '), /did not finish in 5 seconds \(1 of 2 files were loaded\)/);
});

test('a project with nothing to load is not an engine run', async () => {
  const root = project({});
  let asked = false;
  const check = await checkProject(openProject(root), { binary: BIN, relation: 'same', ask: async () => { asked = true; return {}; } });
  assert.equal(asked, false);
  assert.equal(check.ran, false);
});

test('strict mode writes the warnings into the copy, merged with the project\'s own override.cfg, and the project is untouched', { skip: !posix }, async () => {
  const bin = temp('unslop-fake-');
  const godot = fakeGodot(bin, { output: '' });
  const copy = join(bin, 'override-copy.cfg');
  const mine = '[display]\n\nwindow/size/viewport_width=640\n';
  const root = project({ 'a.gd': 'extends Node\n', 'override.cfg': mine });
  const before = treeHash(root);
  // A private temp folder, so another run on the machine cannot add to what this test counts.
  const scratch = temp('unslop-scratch-');
  const realTmp = process.env.TMPDIR;
  const leftovers = () => readdirSync(scratch).length;
  const had = leftovers();
  process.env.FAKE_COPY = copy;
  process.env.TMPDIR = scratch;
  try {
    const check = await checkProject(openProject(root), { binary: { path: godot, version: '4.2.2', channel: 'stable' }, relation: 'same', strict: true });
    assert.equal(check.complete, true);
    assert.equal(check.checked, 1);
  } finally {
    delete process.env.FAKE_COPY;
    if (realTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = realTmp;
  }
  const seen = readFileSync(copy, 'utf8');
  assert.match(seen, /window\/size\/viewport_width=640/);
  assert.match(seen, /gdscript\/warnings\/unsafe_property_access=1/);
  assert.equal(treeHash(root), before, 'the project folder is byte for byte what it was');
  assert.equal(readFileSync(join(root, 'override.cfg'), 'utf8'), mine);
  assert.equal(leftovers(), had, 'no copy and no temporary home is left behind');
});

test('the checking run uses the local debugger only when warnings were asked for', { skip: !posix }, async () => {
  const bin = temp('unslop-fake-');
  const godot = fakeGodot(bin);
  const args = join(bin, 'args.txt');
  const root = project({ 'a.gd': 'extends Node\n' });
  process.env.FAKE_ARGS = args;
  try {
    const run = (strict) => checkProject(openProject(root), { binary: { path: godot, version: '4.2.2', channel: 'stable' }, relation: 'same', strict });
    await run(false);
    await run(true);
  } finally {
    delete process.env.FAKE_ARGS;
  }
  const lines = readFileSync(args, 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  assert.ok(!lines[0].includes('--debug'));
  assert.ok(lines[1].includes('--debug --ignore-error-breaks'));
  assert.ok(lines[0].startsWith('--headless --audio-driver Dummy --xr-mode off'), 'every run starts with the safe flags');
});

test('the command prints the engine\'s errors with their rule and exits 1', { skip: !posix }, async () => {
  const bin = temp('unslop-fake-');
  const out = 'SCRIPT ERROR: Parse Error: Cannot infer the type of "x" variable because the value doesn\'t have a set type.\n          at: GDScript::reload (res://a.gd:3)\n@@UNSLOP_UNLOADED@@ res://a.gd\n';
  const godot = fakeGodot(bin, { output: out });
  const root = project({ 'a.gd': SCRIPT_T001 });
  const before = treeHash(root);
  const r = await runCli(['check', root, '--binary', godot, '--no-color']);
  assert.equal(r.code, 1, r.err);
  assert.match(r.out, /Godot 4\.2\.2 loaded the 1 script from a copy of the project\. Your files were not touched\./);
  assert.match(r.out, /Engine errors \(1\)/);
  assert.match(r.out, /a\.gd:3\s+Cannot infer the type of "x"/);
  assert.match(r.out, /\[T001: the scan reports it too\]/);
  assert.match(r.out, /unslop-godot check · Godot 4\.2\.2 · 1 error/);
  assert.equal(treeHash(root), before);
});

test('errors in a script the engine could not load are said to be unreached; others are said to be invisible to it', { skip: !posix }, async () => {
  const bin = temp('unslop-fake-');
  const out = 'SCRIPT ERROR: Parse Error: Unexpected "Identifier" in class body.\n          at: GDScript::reload (res://a.gd:2)\n@@UNSLOP_UNLOADED@@ res://a.gd\n';
  const godot = fakeGodot(bin, { output: out });
  const root = project({
    'a.gd': 'extends KinematicBody2D\nexport var speed = 1\nvar k = KinematicBody2D.new()\n',
    'b.gd': 'extends Node\nfunc f():\n\tvar k = KinematicBody2D.new()\n',
  });
  const r = await runCli(['check', root, '--binary', godot, '--no-color']);
  const text = r.out;
  const stopped = text.slice(text.indexOf('never reached these'));
  assert.match(text, /The scan found 2 errors\n\s+The engine stops at the first error in a script it cannot load, so it never reached these\./);
  assert.match(text, /a\.gd:1\s+V001/);
  assert.match(text, /The scan found 1 error\n\s+The engine did not mention these\./);
  assert.match(stopped.slice(stopped.indexOf('b.gd')), /b\.gd:3\s+V001/);
});

test('--json is the same document the scan prints, with the engine\'s part added', { skip: !posix }, async () => {
  const bin = temp('unslop-fake-');
  const godot = fakeGodot(bin, { output: '' });
  const root = project({ 'a.gd': 'extends Node\n' });
  const r = await runCli(['check', root, '--binary', godot, '--json']);
  assert.equal(r.code, 0, r.err);
  const doc = JSON.parse(r.out);
  assert.equal(doc.tool, 'unslop-godot');
  assert.equal(doc.verification, 'engine-verified');
  assert.equal(doc.binary.version, '4.2.2');
  assert.equal(doc.engine.errors, 0);
  assert.equal(doc.engine.complete, true);
  assert.deepEqual(doc.engine.files, { scripts: 1, scenes: 0 });
});

test('without a binary the command says what to set and exits 2', async () => {
  const root = project({ 'a.gd': 'extends Node\n' });
  const saved = { ...process.env };
  for (const k of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[k];
  try {
    const r = await runCli(['check', root, '--binary', '/nonexistent/godot']);
    assert.equal(r.code, 2);
    assert.match(r.err, /No Godot binary was found/);
    assert.match(r.err, /The path you named, \/nonexistent\/godot, is not a file\./);
    assert.match(r.err, /GODOT_BIN/);
  } finally {
    Object.assign(process.env, saved);
  }
});

test('a Godot 3 project is not sent to a Godot 4 engine', async () => {
  const root = temp();
  writeFileSync(join(root, 'project.godot'), 'config_version=4\n\n[application]\nconfig/name="Old"\n');
  writeFileSync(join(root, 'a.gd'), 'extends Node\n');
  const r = await runCli(['check', root, '--binary', '/nonexistent/godot']);
  assert.equal(r.code, 2);
  assert.match(r.err, /Godot 3 project/);
});
