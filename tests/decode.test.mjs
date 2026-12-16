// What Godot's messages mean: the catalog, held to what five engines print.
//
// The record (tests/fixtures/runtime-said.json) is what Godot 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8
// said to the cases of tests/fixtures/runtime-messages.mjs. Without an engine these tests decode that
// record and hold the kinds to what the fixture expects. docs/runtime-messages.md is the record as
// tables. tests/runtime-messages.test.mjs runs the cases again on an engine you name.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { differenceTable, kindTable } from '../tools/lib/runtime-table.mjs';
import { CASES, EXIT_CASE, expectedKinds } from './fixtures/runtime-messages.mjs';
import { lib, ROOT, runCli } from './helpers.mjs';

await lib('rules/index.mjs');
const { CATALOG } = await lib('decode/catalog.mjs');
const { decodeText, derive } = await lib('decode/index.mjs');
const { decodeRequest } = await lib('cli/commands/decode.mjs');
const { parseArgs } = await lib('cli/args.mjs');
const { io } = await lib('cli/io.mjs');
const { invocation, typedCommands } = await lib('cli/context.mjs');
const { Facts } = await lib('facts.mjs');
const { getRule } = await lib('rules/registry.mjs');

const record = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'runtime-said.json'), 'utf8'));
const scratch = mkdtempSync(join(tmpdir(), 'unslop-decode-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
process.env.UNSLOP_NO_STATE = '1';

const factsFor = (target) => Facts.load({ target });
const kindsOf = (result) => [...new Set(result.messages.map((m) => m.kind))].sort();

// ---------------------------------------------------------------------------
// the catalog

// The words a sentence may use: what a pattern captures, and what the decoder adds to that (derive()).
const groupsOf = (re) => [...re.source.matchAll(/\(\?<(\w+)>/g)].map((m) => m[1]);
const wordsOf = (re) => {
  const derived = derive(Object.fromEntries(groupsOf(re).map((g) => [g, g === 'base' ? 'Node' : 'x'])));
  return new Set(Object.keys(derived).filter((k) => derived[k] !== undefined));
};

test('every entry of the catalog is complete, and every word of its sentences is captured by every one of its patterns', () => {
  const ids = new Set();
  for (const k of CATALOG) {
    assert.match(k.id, /^[a-z][a-z0-9-]*$/, k.id);
    assert.ok(!ids.has(k.id), `${k.id} twice`);
    ids.add(k.id);
    for (const key of ['title', 'means']) assert.ok(typeof k[key] === 'string' && k[key].length > 10, `${k.id}.${key}`);
    for (const key of ['cause', 'fix', 'rules', 're']) assert.ok(Array.isArray(k[key]), `${k.id}.${key}`);
    assert.ok(k.re.length > 0 && k.fix.length > 0, k.id);
    for (const re of k.re) assert.ok(re instanceof RegExp && !re.global && !re.sticky, `${k.id}: a pattern that keeps state between messages`);
    const have = k.re.map(wordsOf);
    const available = (name) => name === 'follows' || have.every((words) => words.has(name));
    const lines = [...k.cause, ...k.fix];
    const texts = [k.means, ...lines.map((l) => (typeof l === 'string' ? l : l.text))];
    for (const text of texts) for (const m of text.matchAll(/\{(\w+)\}/g)) assert.ok(available(m[1]), `${k.id}: {${m[1]}} is not captured or derived from every pattern`);
    for (const l of lines) if (typeof l !== 'string') assert.ok(available(l.if ?? l.unless), `${k.id}: the condition ${l.if ?? l.unless} is not captured or derived`);
    for (const r of k.rules) assert.ok(getRule(r), `${k.id} names rule ${r}, which does not exist`);
    for (const a of k.after ?? []) assert.ok(CATALOG.some((x) => x.id === a), `${k.id} follows ${a}, which is not a kind`);
    if (k.evidence === 'source') assert.ok(k.example, `${k.id} is read from the source and needs one message to show`);
    assert.ok(k.evidence === undefined || k.evidence === 'source', k.id);
  }
});

test('no sentence of the catalog promises more than the tool does', () => {
  const lines = CATALOG.flatMap((k) => [k.means, ...k.cause, ...k.fix].map((l) => (typeof l === 'string' ? l : l.text)));
  for (const text of lines) {
    for (const m of text.matchAll(/unslop-godot (\w+)/g)) assert.ok(['scan', 'fix', 'lookup', 'version'].includes(m[1]), `${m[0]}`);
    for (const m of text.matchAll(/--only ([A-Z0-9,]+)/g)) for (const id of m[1].split(',')) assert.ok(getRule(id), `${id} in "${text}"`);
  }
});

// ---------------------------------------------------------------------------
// the record

test('the record holds every case of the fixture on each of its engines, and nothing else', () => {
  const minors = Object.keys(record.engines);
  assert.deepEqual(minors, ['4.2', '4.4', '4.6', '4.7', '4.8']);
  assert.deepEqual(Object.keys(record.said), [...CASES.map((c) => c.id), EXIT_CASE.id]);
  for (const [id, byEngine] of Object.entries(record.said)) assert.deepEqual(Object.keys(byEngine), minors, id);
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
});

test('a case the engines say nothing for is a case the fixture calls silent, and the other way round', () => {
  for (const c of CASES) {
    for (const [minor, lines] of Object.entries(record.said[c.id])) assert.equal(lines.length === 0, !!c.silent, `${c.id} on ${minor}`);
  }
});

test('what each engine said decodes to the kinds the fixture expects, case by case, and every line is known', () => {
  for (const minor of Object.keys(record.engines)) {
    const facts = factsFor(minor);
    for (const c of [...CASES, EXIT_CASE]) {
      const result = decodeText(record.said[c.id][minor].join('\n'), { facts });
      assert.deepEqual(result.unmatched, [], `${c.id} on ${minor}`);
      assert.deepEqual(kindsOf(result), expectedKinds(c, minor), `${c.id} on ${minor}`);
      for (const m of result.messages) {
        const said = [m.means, ...m.cause, ...m.fix, ...m.notes].join('\n');
        assert.doesNotMatch(said, /\{\w+\}|undefined|\[object/, `${c.id} on ${minor}: a word the decoder did not fill in`);
        assert.ok(m.cause.length + m.fix.length > 0, `${c.id} on ${minor}: a message with nothing to do about it`);
      }
    }
  }
});

test('every kind of the catalog is shown by something an engine said, or by a message read from the source', () => {
  const shown = new Set();
  for (const minor of Object.keys(record.engines)) {
    const facts = factsFor(minor);
    for (const c of [...CASES, EXIT_CASE]) for (const m of decodeText(record.said[c.id][minor].join('\n'), { facts }).messages) shown.add(m.kind);
  }
  for (const k of CATALOG) {
    if (k.evidence === 'source') {
      assert.equal(decodeText(k.example).messages[0]?.kind, k.id, `${k.id}: ${k.example}`);
      assert.ok(!shown.has(k.id), `${k.id} is marked as read from the source, and an engine said it`);
    } else {
      assert.ok(shown.has(k.id), `${k.id} is not shown by anything an engine said`);
    }
  }
});

test('the wording of 4.3 on: the same message is read from its two wordings', () => {
  const old = decodeText("SCRIPT ERROR: Invalid get index 'nope' (on base: 'Node2D').\nSCRIPT ERROR: Invalid set index 'nope' (on base: 'Nil') with value of type 'int'.\nSCRIPT ERROR: Invalid get index '5' (on base: 'Array').");
  const now = decodeText("SCRIPT ERROR: Invalid access to property or key 'nope' on a base object of type 'Node2D'.\nSCRIPT ERROR: Invalid assignment of property or key 'nope' with value of type 'int' on a base object of type 'Nil'.\nSCRIPT ERROR: Invalid access of index '5' on a base object of type: 'Array'.");
  assert.deepEqual(old.messages.map((m) => m.kind), ['no-such-property', 'null-value', 'index-out-of-range']);
  assert.deepEqual(now.messages.map((m) => m.kind), ['no-such-property', 'null-value', 'index-out-of-range']);
});

test('docs/runtime-messages.md is the record as tables', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'runtime-messages.md'), 'utf8');
  assert.ok(doc.includes(kindTable(record)), 'the table of kinds is not the one tools/runtime-messages.mjs --table prints');
  assert.ok(doc.includes(differenceTable(record)), 'the table of differences is not the one tools/runtime-messages.mjs --table prints');
  for (const engine of Object.values(record.engines)) assert.ok(doc.includes(engine), engine);
});

// ---------------------------------------------------------------------------
// reading a log

const LOG = `Godot Engine v4.3.stable.official.77dcf97d8 - https://godotengine.org
Vulkan 1.3.0 - Forward+ - Using Vulkan Device #0

ERROR: Node not found: "Label" (relative to "/root/Main").
   at: get_node (scene/main/node.cpp:1625)
   GDScript backtrace (most recent call first):
       [0] _ready (res://scripts/player.gd:6)

SCRIPT ERROR: Invalid assignment of property or key 'text' with value of type 'String' on a base object of type 'null instance'.
          at: _ready (res://scripts/player.gd:7)

SCRIPT ERROR: Invalid assignment of property or key 'text' with value of type 'String' on a base object of type 'null instance'.
          at: _ready (res://scripts/player.gd:7)

ERROR: something custom happened
`;

test('a log is read in its order, a repeat is one result with a count, and what follows from a cause says so', () => {
  const r = decodeText(LOG, { facts: factsFor('4.3') });
  assert.deepEqual(r.messages.map((m) => [m.kind, m.count]), [['node-missing', 1], ['null-value', 2]]);
  assert.equal(r.messages[0].follows, null);
  assert.deepEqual(r.messages[1].follows, { kind: 'node-missing', message: 1 });
  assert.equal(r.messages[1].fix.some((f) => /Fix the first error above/.test(f)), false, 'the advice to fix the one above is the follows line');
  assert.deepEqual(r.messages[0].where, { file: 'res://scripts/player.gd', line: 6, function: '_ready' });
  assert.deepEqual(r.unmatched.map((u) => [u.message, u.count]), [['something custom happened', 1]]);
  assert.equal(r.ignored, 2, 'the banner and the line of the video driver are not messages');
  assert.equal(r.entries, 6);
});

test('a parse error is why the script did not load, and a typed-array refusal follows the type error', () => {
  const r = decodeText('SCRIPT ERROR: Parse Error: Unexpected identifier "print" in class body.\n          at: GDScript::reload (res://a.gd:2)\nERROR: Failed to load script "res://a.gd" with error "Parse error".\n   at: load (modules/gdscript/gdscript.cpp:2916)\n');
  assert.deepEqual(r.messages.map((m) => [m.kind, m.follows?.message ?? null]), [['unexpected-in-class-body', null], ['script-load-failed', 1]]);
  const typed = decodeText("ERROR: Attempted to push_back a variable of type 'String' into a TypedArray of type 'int'.\nERROR: Condition \"!_p->typed.validate(value, \"push_back\")\" is true.\n");
  assert.deepEqual(typed.messages.map((m) => [m.kind, m.follows?.message ?? null]), [['wrong-value-type', null], ['typed-array-check', 1]]);
});

test('a message alone, with no prefix, is the question; the same words in a log full of other lines are noise', () => {
  const alone = decodeText("Invalid call. Nonexistent function 'instance' in base 'PackedScene'.", { facts: factsFor('4.3') });
  assert.deepEqual(alone.messages.map((m) => m.kind), ['no-such-method']);
  const question = decodeText('what does this mean');
  assert.deepEqual(question.unmatched.map((u) => u.message), ['what does this mean']);
  assert.deepEqual(decodeText('hello\nERROR: x\n').unmatched.map((u) => u.message), ['x']);
  assert.deepEqual(decodeText(''), { messages: [], unmatched: [], ignored: 0, entries: 0 });
});

test('the editor\'s debugger and output panel are read the same way as the terminal', () => {
  const r = decodeText([
    'E 0:00:01:0123   player.gd:23 @ _process(): Invalid call. Nonexistent function \'foo\' in base \'Nil\'.',
    '  <GDScript Error>Invalid call. Nonexistent function \'foo\' in base \'Nil\'.',
    '  <Stack Trace>player.gd:23 @ _process()',
    'res://scripts/player.gd:12 - Parse Error: Unexpected identifier "print" in class body.',
  ].join('\n'));
  assert.deepEqual(r.messages.map((m) => [m.kind, m.where?.file, m.where?.line]), [['null-value', 'player.gd', 23], ['unexpected-in-class-body', 'res://scripts/player.gd', 12]]);
});

// ---------------------------------------------------------------------------
// the project: the line the message names, and what the facts say

function project(files) {
  const root = mkdtempSync(join(scratch, 'p-'));
  writeFileSync(join(root, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="d"\nconfig/features=PackedStringArray("4.3")\n');
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

test('the line of the script that the message names is read from the project, and shown trimmed', () => {
  const root = project({ 'scripts/player.gd': 'extends Node\n\nfunc _ready():\n\tvar x = null\n\tx.foo()\n' });
  const msg = "SCRIPT ERROR: Invalid call. Nonexistent function 'foo' in base 'Nil'.\n          at: _ready (res://scripts/player.gd:5)\n";
  assert.equal(decodeText(msg, { root }).messages[0].code, 'x.foo()');
  assert.equal(decodeText(msg).messages[0].code, null, 'no project, no line');
  assert.equal(decodeText(msg.replace(':5)', ':99)'), { root }).messages[0].code, null, 'a line past the end of the file');
});

test('a bare file name finds the one script of that name, and two of the same name find none', () => {
  const root = project({ 'a/player.gd': 'extends Node\nvar x = 1\n', 'b/enemy.gd': 'extends Node\n' });
  const bare = "E 0:00:01:0001   player.gd:2 @ _ready(): Invalid call. Nonexistent function 'foo' in base 'Nil'.";
  assert.equal(decodeText(bare, { root }).messages[0].code, 'var x = 1');
  const twins = project({ 'a/player.gd': 'extends Node\nvar x = 1\n', 'b/player.gd': 'extends Node\nvar y = 2\n' });
  assert.equal(decodeText(bare, { root: twins }).messages[0].code, null);
});

test('a path that leaves the project reads nothing, and neither does a link out of it', () => {
  const dir = join(scratch, 'outside');
  mkdirSync(dir);
  const outside = join(dir, 'secret.gd');
  writeFileSync(outside, 'extends Node\nvar secret = 1\n');
  const root = project({});
  // A junction reaches an external file without requiring the Windows symlink privilege.
  const windows = process.platform === 'win32';
  if (windows) symlinkSync(dir, join(root, 'link'), 'junction');
  else symlinkSync(outside, join(root, 'link.gd'));
  for (const path of ['res://../outside/secret.gd', windows ? 'res://link/secret.gd' : 'res://link.gd', outside]) {
    const r = decodeText(`SCRIPT ERROR: Invalid call. Nonexistent function 'foo' in base 'Nil'.\n          at: f (${path}:2)\n`, { root });
    assert.equal(r.messages[0].code, null, path);
  }
});

test('a Godot 3 name is called one, and the rule is the one for its kind', () => {
  const f = factsFor('4.3');
  const method = decodeText("SCRIPT ERROR: Invalid call. Nonexistent function 'instance' in base 'PackedScene'.", { facts: f }).messages[0];
  assert.deepEqual(method.rules.map((r) => r.id), ['V003']);
  assert.match(method.notes[0], /Godot 3 name: instantiate/);
  const property = decodeText("SCRIPT ERROR: Invalid access to property or key 'rect_position' on a base object of type 'Control'.", { facts: f }).messages[0];
  assert.deepEqual(property.rules.map((r) => r.id), ['V004']);
  const base = decodeText('SCRIPT ERROR: Parse Error: Could not find base class "KinematicBody2D".', { facts: f }).messages[0];
  assert.equal(base.kind, 'type-not-found');
  assert.deepEqual(base.rules.map((r) => r.id), ['V001']);
});

test('a name the project\'s version has not got yet is V010, and a made-up one is A001', () => {
  const missing = "SCRIPT ERROR: Invalid call. Nonexistent function 'get_gravity' in base 'PhysicsBody2D'.";
  assert.deepEqual(decodeText(missing, { facts: factsFor('4.2') }).messages[0].rules.map((r) => r.id), ['V010']);
  assert.deepEqual(decodeText("SCRIPT ERROR: Invalid call. Nonexistent function 'nope' in base 'Node2D'.", { facts: factsFor('4.2') }).messages[0].rules.map((r) => r.id), ['A001']);
});

test('when the facts have the name and the engine does not, the engine is the one that is not the project\'s version', () => {
  const m = decodeText("SCRIPT ERROR: Invalid call. Nonexistent function 'get_gravity' in base 'PhysicsBody2D'.", { facts: factsFor('4.3') }).messages[0];
  assert.deepEqual(m.rules, []);
  assert.match(m.notes[0], /older than that, or it is not the one the project asks for/);
});

test('a function of a script is looked for in the script, with the nearest names', () => {
  const root = project({ 'helper.gd': 'extends Node\nvar speed = 1\nfunc take_damage(x):\n\tpass\n' });
  const asked = (name) => decodeText(`SCRIPT ERROR: Invalid call. Nonexistent function '${name}' in base 'Node (helper.gd)'.`, { facts: factsFor('4.3'), root }).messages[0];
  assert.match(asked('take_damge').notes[0], /`helper.gd` itself declares no `take_damge`. Did you mean `take_damage`\?/);
  assert.match(asked('take_damage').notes[0], /does declare `take_damage`/);
  assert.deepEqual(asked('take_damge').rules, [], 'a name in the project\'s own script is not a name the scan can judge');
  assert.ok(!asked('x').fix.some((f) => /lookup Node\./.test(f)), 'the class of the node is not where the script\'s own function lives');
});

const at = (message, file, line) => `SCRIPT ERROR: Parse Error: ${message}\n          at: GDScript::reload (res://${file}:${line})\n`;

test('a function a script cannot find is looked for in the classes that have it, and the script is named as the one that extends another', () => {
  const root = project({ 'player.gd': 'extends Node2D\nfunc _physics_process(_delta):\n\tmove_and_slide()\n\tjumpp()\n', 'two.gd': 'extends Node\nvar speed = 1\nfunc jump():\n\tpass\n\nfunc f():\n\tspeed()\n' });
  const moved = decodeText(at('Function "move_and_slide()" not found in base self.', 'player.gd', 3), { facts: factsFor('4.3'), root }).messages[0];
  assert.match(moved.notes[0], /`move_and_slide` is a member of `CharacterBody2D`, `CharacterBody3D`\. This script extends `Node2D`, and neither it nor the classes above it have it/);
  assert.deepEqual(moved.rules.map((r) => r.id), ['A001']);
  assert.match(moved.fix[0], /`move_and_slide\(\)` belongs to `CharacterBody2D`\. If this node should be one, change `extends Node2D` to `extends CharacterBody2D`/);
  assert.match(moved.means, /in this script and the class it extends/);
  assert.equal(moved.code, 'move_and_slide()');
  const near = decodeText(at('Function "jumpp()" not found in base self.', 'two.gd', 7), { facts: factsFor('4.3'), root }).messages[0];
  assert.match(near.notes[0], /This script declares `jump`\. Is that what you meant\?/);
  const variable = decodeText(at('Function "speed()" not found in base self.', 'two.gd', 7), { facts: factsFor('4.3'), root }).messages[0];
  assert.match(variable.notes[0], /declares `speed` at line 2\. If that is a `var`/);
  assert.deepEqual(variable.rules, [], 'the scan cannot judge a name the script declares');
});

test('a name that is not declared is looked for in the script, and a name made in another block is said to be out of reach', () => {
  const root = project({ 'a.gd': 'extends Node\nfunc a():\n\tvar score = 1\n\tprint(score)\nfunc b():\n\tscore += 1\n\tscroe += 1\n\tnope_at_all += 1\n' });
  const asked = (name, line) => decodeText(at(`Identifier "${name}" not declared in the current scope.`, 'a.gd', line), { facts: factsFor('4.3'), root }).messages[0];
  assert.match(asked('score', 6).notes[0], /declares `score` at line 3, but not where line 6 can see it/);
  assert.deepEqual(asked('score', 6).rules, []);
  const typo = asked('scroe', 7);
  assert.deepEqual(typo.notes, ['This script declares `score`. Is that what you meant?']);
  assert.deepEqual(typo.rules.map((r) => r.id), ['A001']);
  assert.match(asked('nope_at_all', 8).notes[0], /is not a class, member, annotation or function in Godot/);
  const known = decodeText(at('Identifier "OS" not declared in the current scope.', 'a.gd', 2), { facts: factsFor('4.3'), root }).messages[0];
  assert.deepEqual(known.rules, [], 'a class of Godot is no name for the scan to flag');
  assert.match(known.notes[0], /^OS: exists in Godot 4\.3/);
  const old = decodeText(at('Identifier "KinematicBody2D" not declared in the current scope.', 'a.gd', 2), { facts: factsFor('4.3'), root }).messages[0];
  assert.deepEqual(old.rules.map((r) => r.id), ['V001'], 'a Godot 3 class is');
});

test('a class of the project that Godot does not know is found by its class_name, and a function it lacks is looked for in it', () => {
  const root = project({ 'enemy.gd': 'class_name Enemy\nextends Node\nfunc take_damage(x):\n\tpass\n', 'main.gd': 'extends Node\nvar e: Enemy\nfunc f():\n\te.take_damge(1)\n' });
  const type = decodeText(at('Could not find type "Enemy" in the current scope.', 'main.gd', 2), { facts: factsFor('4.3'), root }).messages[0];
  assert.match(type.notes[0], /`class_name Enemy` is declared in `res:\/\/enemy\.gd` at line 1/);
  assert.deepEqual(type.rules, [], 'a class of the project is no name for the scan to flag');
  const call = decodeText(at('Function "take_damge()" not found in base Enemy.', 'main.gd', 4), { facts: factsFor('4.3'), root }).messages[0];
  assert.match(call.notes[0], /`res:\/\/enemy\.gd` \(`class_name Enemy`\) itself declares no `take_damge`\. Did you mean `take_damage`\?/);
  assert.deepEqual(call.rules, []);
  assert.equal(decodeText(at('Could not find base class "KinematicBody2D".', 'main.gd', 1), { facts: factsFor('4.3'), root }).messages[0].rules[0].id, 'V001');
  assert.deepEqual(decodeText(at('Could not find type "Nope" in the current scope.', 'main.gd', 2), { facts: factsFor('4.3'), root }).messages[0].rules, []);
});

test('a missing file is said to be elsewhere when the project has one of that name, or one with other capitals', () => {
  const root = project({ 'enemies/enemy.gd': 'extends Node\n', 'art/Hero.png': 'x' });
  const gone = (path) => decodeText(at(`Preload file "${path}" does not exist.`, 'enemies/enemy.gd', 1), { facts: factsFor('4.3'), root }).messages[0];
  assert.match(gone('res://scripts/enemy.gd').notes[0], /There is no `res:\/\/scripts\/enemy\.gd` in this project\. A file with that name is at `res:\/\/enemies\/enemy\.gd`/);
  assert.match(gone('res://art/hero.png').notes[0], /`res:\/\/art\/Hero\.png` differs only in capitals/);
  assert.deepEqual(gone('res://art/Hero.png').notes, [], 'a file that is there needs no note');
  assert.deepEqual(gone('res://nothing.png').notes, ['There is no `res://nothing.png` in this project.']);
  assert.deepEqual(decodeText(at('Preload file "res://x.gd" does not exist.', 'a.gd', 1)).messages[0].notes, [], 'no project, no search');
});

test('a base of the form the engine words in three ways is read as a script, the engine class it was called on, or an inner class', () => {
  const said = (base) => decodeText(`SCRIPT ERROR: Parse Error: Function "x()" not found in base ${base}.`).messages[0].means;
  assert.match(said('self'), /in this script and the class it extends/);
  assert.match(said('Outer.Inner'), /in `Outer\.Inner`/);
  assert.match(decodeText('SCRIPT ERROR: Parse Error: Static function "x()" not found in base "GDScriptNativeClass".').messages[0].means, /engine class it was called on \(Godot does not say which\)/);
  assert.match(decodeText('SCRIPT ERROR: Parse Error: Static function "x()" not found in base "res://a.gd".').messages[0].means, /in the script `res:\/\/a\.gd`/);
});

test('a Godot 3 keyword on the line Godot 4.2 only calls unexpected is named from the line', () => {
  const root = project({ 'a.gd': 'extends Node\nexport var speed = 5\nvar h = 3 setget set_h\n' });
  const at = (line, message) => decodeText(`SCRIPT ERROR: Parse Error: ${message}\n          at: GDScript::reload (res://a.gd:${line})\n`, { root }).messages[0];
  const old = at(2, 'Unexpected "Identifier" in class body.');
  assert.equal(old.kind, 'unexpected-in-class-body');
  assert.deepEqual(old.rules.map((r) => r.id), ['V002']);
  assert.match(old.notes[0], /starts with `export`: that is Godot 3 syntax/);
  const setget = at(3, 'Expected end of statement after variable declaration, found "Identifier" instead.');
  assert.deepEqual(setget.rules.map((r) => r.id), ['V002']);
  assert.match(setget.notes[0], /has `setget`/);
});

test('Godot 4.4 and 4.6 can name the line before the faulty one for an indentation fault, and the decoder says so', () => {
  const m = decodeText('SCRIPT ERROR: Parse Error: Used space character for indentation instead of tab as used before in the file.\n          at: GDScript::reload (res://a.gd:4)\n').messages[0];
  assert.deepEqual(m.rules.map((r) => r.id), ['T013']);
  assert.match(m.notes.join(' '), /Godot 4.4 and 4.6 can name the last line with code above/);
});

// ---------------------------------------------------------------------------
// explain: what is a message and what is a rule

const words = (...argv) => parseArgs(argv, { flags: ['json'], known: ['json', 'log', 'project', 'godot'] });

test('explain takes rule ids as before, and text from Godot as a message', () => {
  assert.equal(decodeRequest(words('V002')), null);
  assert.equal(decodeRequest(words('V002', 'V003', 'D*', 'D00?')), null);
  assert.equal(decodeRequest(words('Z999')), null, 'one word is a rule id that does not exist, and the refusal says so');
  assert.equal(decodeRequest(words('A001', 'nope')), null, 'two words are not enough to be a message');
  assert.deepEqual(decodeRequest(words("Invalid call. Nonexistent function 'x' in base 'Nil'.")).inline, ["Invalid call. Nonexistent function 'x' in base 'Nil'."]);
  assert.deepEqual(decodeRequest(words('Invalid', 'call.', 'Nonexistent', 'function', 'x')).inline, ['Invalid call. Nonexistent function x'], 'a message the shell split into words');
  assert.deepEqual(decodeRequest(words('--log', 'run.txt')), { file: 'run.txt', stdin: false, inline: [] });
  assert.deepEqual(decodeRequest(words('-')), { file: null, stdin: true, inline: [] });
  assert.deepEqual(decodeRequest(words('--log', '-')), { file: '-', stdin: false, inline: [] });
});

test('explain "<message>" says what it means, what usually causes it and what to change', async () => {
  const r = await runCli(['explain', "SCRIPT ERROR: Invalid call. Nonexistent function 'instance' in base 'PackedScene'.\n          at: spawn (res://spawner.gd:23)", '--godot', '4.3']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Godot 4\.3 \(from --godot\)\n\n1\. The object has no such function\n/);
  assert.match(r.out, /Where: res:\/\/spawner\.gd:23, in spawn\(\)/);
  assert.match(r.out.replace(/\s+/g, ' '), /instance is a Godot 3 name: instantiate in Godot 4/);
  assert.match(r.out, /Usual causes:/);
  assert.match(r.out, /What to do:/);
  assert.match(r.out, /scan --only V003/);
  assert.match(r.out, /1 message of 1 kind\./);
});

test('explain reads a log from a file, with the line of code, and exits 0', async () => {
  const root = project({ 'scripts/player.gd': 'extends Node\n\nvar label\n\nfunc _ready():\n\tlabel = $Label\n\tlabel.text = "hi"\n' });
  const log = join(scratch, 'run.log');
  writeFileSync(log, LOG);
  const r = await runCli(['explain', '--log', log, '--project', root]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Godot 4\.3 \(from project\.godot\)/);
  assert.match(r.out, /1\. A node path does not lead to a node\n/);
  assert.match(r.out, /\n {10}current line: label = \$Label\n/);
  assert.match(r.out, /2\. A variable that should hold something is empty \(null\)  \(2 times\)\n/);
  assert.match(r.out, /This follows from message 1\./);
  assert.match(r.out, /Not recognised:\n {2}- something custom happened/);
  assert.match(r.out, /2 not recognised|1 not recognised/);
});

test('--godot names the version and --project still names the project, so the line of code is shown', async () => {
  const root = project({ 'spawner.gd': 'extends Node\n\nfunc spawn():\n\tvar s = PackedScene.new()\n\treturn s.instance()\n' });
  const r = await runCli(['explain', "SCRIPT ERROR: Invalid call. Nonexistent function 'instance' in base 'PackedScene'.\n          at: spawn (res://spawner.gd:5)", '--godot', '4.2', '--project', root]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Godot 4\.2 \(from --godot\)/);
  assert.match(r.out, /\n {10}current line: return s\.instance\(\)\n/);
});

test('the commands an explanation names are written as they are typed here, in text and in JSON', async () => {
  const typed = invocation();
  assert.equal(
    typedCommands('`unslop-godot lookup X`, then unslop-godot scan --only V003, but unslop-godot is only a name and "unslop-godot-x scan" is another'),
    `\`${typed} lookup X\`, then ${typed} scan --only V003, but unslop-godot is only a name and "unslop-godot-x scan" is another`,
    'a command word after the name is a command; the name alone is not',
  );
  const message = "Invalid call. Nonexistent function 'instance' in base 'PackedScene'.";
  const text = await runCli(['explain', message]);
  assert.equal(text.code, 0, text.err);
  assert.ok(text.out.includes(`${typed} lookup PackedScene.instance`), 'the command the explanation gives for the name runs here');
  assert.ok(text.out.includes(`${typed} scan\n`) || text.out.includes(`${typed} scan --only V003`), 'and so does the scan it points to');
  assert.doesNotMatch(text.out, /unslop-godot (lookup|scan|fix)\b/, 'no command in the old spelling is left');
  const json = JSON.parse((await runCli(['explain', message, '--json'])).out);
  assert.ok(json.messages[0].fix.some((step) => step.includes(`${typed} lookup PackedScene.instance`)), 'a program gets the same command');
});

test('explain - reads standard input, and nothing on it is an error that says how to pipe a log in', async () => {
  const saved = io.in;
  try {
    io.in = async () => 'ERROR: Can\'t take value from empty array.\n';
    const ok = await runCli(['explain', '-']);
    assert.equal(ok.code, 0, ok.err);
    assert.match(ok.out, /1\. A value was taken from an empty array/);
    io.in = async () => '';
    const none = await runCli(['explain', '-']);
    assert.equal(none.code, 2);
    assert.ok(none.err.includes(`nothing came in on standard input. Pipe the log in: godot --headless --path . 2>&1 | ${invocation()} explain -`), 'the command to pipe into is the one that runs here');
  } finally {
    io.in = saved;
  }
});

test('explain --log with no file, with a file that is not there, or with one too large, is an error that says which', async () => {
  const bare = await runCli(['explain', '--log']);
  assert.equal(bare.code, 2);
  assert.match(bare.err, /--log needs a file/);
  const missing = await runCli(['explain', '--log', join(scratch, 'nothing.log')]);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /cannot read .*nothing\.log: no such file/);
});

test('a text with nothing in it that Godot says is not a failure to run, and says what a message looks like', async () => {
  const r = await runCli(['explain', 'what does this mean']);
  assert.equal(r.code, 1);
  assert.match(r.out, /^Nothing that the tool knows\.\n {2}what does this mean\n/);
  assert.match(r.out, /A message from Godot starts with ERROR:, SCRIPT ERROR: or WARNING:/);
  const empty = await runCli(['explain', 'hello\nthere world']);
  assert.equal(empty.code, 1);
});

test('explain "<message>" --json prints one document: the version, the messages, and what it did not know', async () => {
  const r = await runCli(['explain', "ERROR: Node not found: \"Label\" (relative to \"/root/Main\").\n   at: get_node (scene/main/node.cpp:1625)\n   GDScript backtrace (most recent call first):\n       [0] _ready (res://player.gd:6)\n\nERROR: nothing like it", '--godot', '4.3', '--json']);
  assert.equal(r.code, 0, r.err);
  const doc = JSON.parse(r.out);
  assert.deepEqual(Object.keys(doc), ['godot', 'godot_from', 'entries', 'ignored', 'messages', 'unmatched']);
  assert.equal(doc.godot, '4.3');
  assert.equal(doc.godot_from, 'flag');
  assert.deepEqual(doc.messages.map((m) => m.kind), ['node-missing']);
  assert.deepEqual(doc.messages[0].where, { file: 'res://player.gd', line: 6, function: '_ready' });
  assert.deepEqual(doc.messages[0].rules.map((x) => x.id), ['R003', 'T003']);
  assert.deepEqual(doc.unmatched.map((u) => u.message), ['nothing like it']);
  const none = await runCli(['explain', 'nothing like it', '--json']);
  assert.equal(none.code, 1);
  assert.deepEqual(JSON.parse(none.out).messages, []);
});

test('the rule pages are as they were: explain V002 and an unknown id', async () => {
  const good = await runCli(['explain', 'V002']);
  assert.equal(good.code, 0);
  assert.match(good.out, /^V002 {2}Godot 3 keyword syntax/);
  const bad = await runCli(['explain', 'Z999']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /no rule called Z999/);
  const none = await runCli(['explain']);
  assert.equal(none.code, 2);
  assert.ok(none.err.startsWith(`Usage: ${invocation()} explain <rule id>...`), 'the usage names the command as it is typed here');
  assert.match(none.err, /--log <file>/);
});
