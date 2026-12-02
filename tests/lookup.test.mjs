// `lookup` answers from the facts and the engine's rename tables, for the version asked about.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lib, runCli } from './helpers.mjs';

const { Facts } = await lib('facts.mjs');
const { lookup, signature } = await lib('lookup.mjs');

const at = (version) => ({ facts: Facts.load({ target: version }) });

test('a member that exists says since when and shows its signature', () => {
  const r = lookup('CharacterBody2D.move_and_slide', at('4.2'));
  assert.equal(r.found, true);
  assert.equal(r.existsInTarget, true);
  assert.equal(r.addedIn, '4.0');
  assert.match(r.signature, /^func move_and_slide\(\) -> bool/);
});

test('something added later does not exist in an older target', () => {
  const r = lookup('TileMapLayer', at('4.2'));
  assert.equal(r.found, true);
  assert.equal(r.existsInTarget, false);
  assert.equal(r.addedIn, '4.3');
  assert.match(r.sentence, /does not exist in Godot 4\.2; added in 4\.3/);
  assert.equal(lookup('TileMapLayer', at('4.3')).existsInTarget, true);
});

test('a member that was deprecated says since when and what replaces it', () => {
  const r = lookup('Control.auto_translate', at('4.4'));
  assert.equal(r.found, true);
  assert.equal(r.deprecatedIn, '4.3');
  assert.deepEqual(r.replacements.map((x) => x.name), ['Node.auto_translate_mode', 'Node.can_auto_translate']);
  assert.match(r.note, /auto_translate_mode/);
});

test('Godot 3 names point at their Godot 4 names', () => {
  assert.deepEqual(lookup('KinematicBody2D', at('4.3')).replacements, ['CharacterBody2D']);
  assert.deepEqual(lookup('instance', at('4.3')).replacements, ['instantiate']);
  assert.match(lookup('yield', at('4.3')).sentence, /await/);
  assert.match(lookup('OS.get_ticks_msec', at('4.3')).sentence, /Time\.get_ticks_msec/);
  assert.match(lookup('parse_json', at('4.3')).sentence, /JSON\.parse_string/);
  assert.match(lookup('CharacterBody2D.move_and_slide_with_snap', at('4.3')).sentence, /floor_snap_length/);
});

test('a misspelt name comes back with the likely one', () => {
  assert.deepEqual(lookup('Sprite2D.textur', at('4.3')).didYouMean, ['Sprite2D.texture']);
  assert.deepEqual(lookup('Nod2D', at('4.3')).didYouMean, ['Node2D']);
  assert.deepEqual(lookup('@exports', at('4.3')).didYouMean, ['@export']);
  assert.equal(lookup('Sprite2D.textur', at('4.3')).found, false);
});

test('a bare member name lists the classes that have it, the usual ones first', () => {
  const r = lookup('get_node', at('4.3'));
  assert.equal(r.kind, 'member-name');
  assert.equal(r.classes[0], 'Node');
  assert.ok(r.classes.length > 1);
});

test('functions, constants and annotations are found', () => {
  assert.equal(lookup('clamp', at('4.3')).kind, 'global');
  assert.equal(lookup('PI', at('4.3')).signature, 'const PI = 3.14159265358979');
  assert.equal(lookup('@export', at('4.3')).kind, 'annotation');
  assert.equal(lookup('@GDScript.@onready', at('4.3')).found, true);
});

test('names that mean something in the object prototype are plain unknown names', () => {
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'Node.constructor', 'constructor.toString']) {
    const r = lookup(name, at('4.3'));
    assert.equal(typeof r.sentence, 'string');
    assert.doesNotMatch(r.sentence, /\[native code\]|=>|function\s*\(/);
  }
});

test('a signature reads like GDScript', () => {
  const hit = Facts.load({ target: '4.3' }).resolve('Area2D', 'body_entered');
  assert.equal(signature(hit), 'signal body_entered(body: Node2D)');
  assert.equal(signature(null), null);
});

test('the command prints the sentence and exits 1 when nothing was found', async () => {
  const ok = await runCli(['lookup', 'Node2D.position', '--godot', '4.3']);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /^Godot 4\.3\n/);
  assert.match(ok.out, /var position: Vector2/);
  const miss = await runCli(['lookup', 'Node2D.nothing_like_this', '--godot', '4.3']);
  assert.equal(miss.code, 1);
  const none = await runCli(['lookup']);
  assert.equal(none.code, 2);
});

test('a target newer than the facts is answered for the newest version they cover, and no sentence claims more', () => {
  const r = lookup('CharacterBody2D.get_gravity', at('4.8'));
  assert.equal(r.target, '4.8');
  assert.equal(r.answeredFor, '4.7.2');
  assert.match(r.sentence, /^CharacterBody2D\.get_gravity: exists in Godot 4\.7\.2; added in 4\.3/);
  for (const name of ['TileMapLayer', 'clamp', '@export', 'get_node', 'Node2D.position', 'KinematicBody2D.move_and_slide']) {
    const answer = lookup(name, at('4.8'));
    assert.equal(answer.answeredFor, '4.7.2', name);
    assert.doesNotMatch(answer.sentence, /Godot 4\.8/, `${name}: ${answer.sentence}`);
  }
  assert.equal(lookup('TileMapLayer', at('4.3')).answeredFor, '4.3', 'a covered target answers for itself');
});

test('a name the facts lack is not called missing from a newer Godot, which may have added it', () => {
  const newer = lookup('Input.get_joy_num_touchpads', at('4.8'));
  assert.equal(newer.found, false);
  assert.match(newer.sentence, /is not in any Godot 4\.0 to 4\.7 class reference\. Godot 4\.8 is newer than the facts, which end at 4\.7\.2, so it may have added this\. Run `check` with a 4\.8 engine to settle it\.$/);
  for (const name of ['Nod2D', 'Node2D.nothing_like_this', '@exports', 'nothing_like_this']) {
    assert.match(lookup(name, at('4.8')).sentence, /Godot 4\.8 is newer than the facts/, name);
    assert.doesNotMatch(lookup(name, at('4.7.2')).sentence, /newer than the facts/, `${name}: a covered target gets no such sentence`);
  }
  assert.doesNotMatch(lookup('', at('4.8')).sentence, /newer than the facts/, 'an empty question is not a name the facts lack');
  assert.doesNotMatch(lookup('KinematicBody2D', at('4.8')).sentence, /newer than the facts/, 'a Godot 3 name was found, so nothing is missing');
});

test('the header says whether the version asked about is newer or older than the facts', async () => {
  const newer = await runCli(['lookup', 'Input.get_joy_num_touchpads', '--godot', '4.8']);
  assert.match(newer.out, /^Godot 4\.8 \(newer than the facts: answering for 4\.7\.2\)\n/);
  assert.equal(newer.code, 1, 'the facts do not have the name, which is what the exit code says');
  assert.match((await runCli(['lookup', 'Node2D.position', '--godot', '3.5'])).out, /^Godot 3\.5 \(older than the facts: answering for 4\.0\)\n/);
  const json = JSON.parse((await runCli(['lookup', 'Node2D.position', '--godot', '4.8', '--json'])).out);
  assert.deepEqual([json.target, json.answered_for], ['4.8', '4.7.2']);
});

test('--json gives one object for one name and a list for several', async () => {
  const one = JSON.parse((await runCli(['lookup', 'Node2D', '--godot', '4.3', '--json'])).out);
  assert.equal(one.kind, 'class');
  const many = JSON.parse((await runCli(['lookup', 'Node2D', 'Node3D', '--godot', '4.3', '--json'])).out);
  assert.equal(many.length, 2);
});

test('every command takes --no-color and --color, so adding one is never an error', async () => {
  for (const argv of [['rules'], ['lookup', 'KinematicBody2D'], ['explain', 'T001'], ['version', '--godot', '4.2']]) {
    for (const flag of ['--no-color', '--color']) {
      const r = await runCli([...argv, flag]);
      assert.equal(r.code, 0, `${argv.join(' ')} ${flag}: ${r.err}`);
    }
  }
});

test('--help after any command prints the help of that command instead of running it', async () => {
  for (const command of ['scan', 'check', 'fix', 'report', 'backup', 'restore', 'rules', 'lookup', 'explain', 'version']) {
    for (const flag of ['--help', '-h']) {
      const r = await runCli([command, flag]);
      assert.equal(r.code, 0, `${command} ${flag}: ${r.err}`);
      assert.ok(r.out.startsWith(`unslop-godot ${command}\n`), `${command} ${flag}: the help of ${command} comes first`);
      assert.match(r.out, /\nUsage:\n {2}\S/);
    }
  }
  for (const argv of [['nonsense', '--help'], ['help', 'nonsense'], ['scna', '-h']]) {
    const unknown = await runCli(argv);
    assert.equal(unknown.code, 2, argv.join(' '));
    assert.equal(unknown.out, '', 'a word that is not a command gets no help page');
    assert.match(unknown.err, new RegExp(`^unslop-godot: no command called "${argv.find((w) => !w.startsWith('-') && w !== 'help')}"\\.`), argv.join(' '));
  }
  const whole = await runCli(['help']);
  assert.equal(whole.code, 0);
  assert.match(whole.out, /^unslop-godot \d[\s\S]*Commands:/, 'help alone is the whole help');
  assert.ok((await runCli(['help', 'scan'])).out.startsWith('unslop-godot scan\n'));
});
