// T014 judges calls by what the project says they do. These cases are about that judgement and
// about the edit; the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixFiles, projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const scan = (files) => withProject({ 'project.godot': projectGodot('4.3'), ...files }, (project) => scanProject(project, { only: ['T014'] }).findings);

const script = (body, head = '') => `extends Node\n\n${head}\n\nfunc _ready() -> void:\n${body.split('\n').map((l) => `\t${l}`).join('\n')}\n`;

test('T014 is sure of a function of the project and less sure of a name nobody defines', () => {
  const sure = scan({ 'a.gd': script('assert(drop())', 'var held := 1\n\nfunc drop() -> bool:\n\theld = 0\n\treturn true') });
  assert.equal(sure.length, 1);
  assert.equal(sure[0].confidence, 'high');
  const guess = scan({ 'a.gd': script('assert(other.consume_all())', 'var other') });
  assert.equal(guess.length, 1);
  assert.equal(guess[0].confidence, 'medium');
});

test('T014 sees through a chain of calls, and stops at a function that only reads', () => {
  const deep = scan({
    'a.gd': script('assert(outer())', 'var count := 0\n\nfunc outer() -> bool:\n\treturn middle()\n\nfunc middle() -> bool:\n\treturn inner()\n\nfunc inner() -> bool:\n\tcount += 1\n\treturn true'),
  });
  assert.equal(deep.length, 1);
  assert.match(deep[0].message, /`outer\(\)`.*calls `middle\(\)`, which calls `inner\(\)`, which assigns `count`/);
  const reads = scan({ 'a.gd': script('assert(outer())', 'var count := 0\n\nfunc outer() -> bool:\n\treturn inner() > 0\n\nfunc inner() -> int:\n\treturn count') });
  assert.deepEqual(reads, []);
});

test('T014 counts what a function does to an object it was given, but not to its own copies', () => {
  const mutates = scan({ 'a.gd': script('assert(spend(self))', 'var coins := 3\n\nfunc spend(who: Node) -> bool:\n\twho.queue_free()\n\treturn true') });
  assert.equal(mutates.length, 1, 'freeing the node that was passed in changes the caller\'s node');
  const copies = scan({ 'a.gd': script('assert(shifted(Vector2.ONE).x > 0)', 'func shifted(v: Vector2) -> Vector2:\n\tv.x += 1.0\n\treturn v') });
  assert.deepEqual(copies, [], 'a Vector2 parameter is a copy');
  const own = scan({ 'a.gd': script('assert(total([1, 2]) == 3)', 'func total(values: Array) -> int:\n\tvar out := 0\n\tfor v in values:\n\t\tout += v\n\treturn out') });
  assert.deepEqual(own, []);
});

test('T014 leaves a test script alone: it does not ship', () => {
  const found = scan({ 'tests/helper.gd': script('assert(drop())', 'var held := 1\n\nfunc drop() -> bool:\n\theld = 0\n\treturn true') });
  assert.deepEqual(found, []);
});

test('T014 takes the call out of a condition that always runs it, and the whole condition when it may not run', () => {
  const head = 'var items := []\nvar ready := true';
  const one = scan({ 'a.gd': script('assert(items.pop_back() == null, "empty")', head) });
  assert.equal(one[0].fix.edits[0].text, 'var result = items.pop_back()\n\tassert(result == null, "empty")');
  const code = scan({ 'a.gd': script('assert(connect("ready", _ready) == OK)', head) });
  assert.equal(code[0].fix.edits[0].text, 'var err = connect("ready", _ready)\n\tassert(err == OK)');
  const behind = scan({ 'a.gd': script('assert(ready and items.pop_back() == null)', head) });
  assert.equal(behind[0].fix.edits[0].text, 'var ok = ready and items.pop_back() == null\n\tassert(ok)');
  const two = scan({ 'a.gd': script('assert(items.pop_back() == items.pop_front())', head) });
  assert.equal(two[0].fix.edits[0].text, 'var ok = items.pop_back() == items.pop_front()\n\tassert(ok)');
});

test('T014 picks a variable name nothing uses, also across several asserts in one function', () => {
  const found = scan({ 'a.gd': script('var result := 1\nassert(items.pop_back() == result)\nassert(items.pop_front() == result)', 'var items := []') });
  assert.deepEqual(found.map((f) => f.fix.edits[0].text), [
    'var result2 = items.pop_back()\n\tassert(result2 == result)',
    'var result3 = items.pop_front()\n\tassert(result3 == result)',
  ]);
});

test('T014 offers no edit when the assert shares its line, and fixing twice changes nothing', () => {
  const head = 'var items := []\nvar on := true';
  const inline = scan({ 'a.gd': script('if on: assert(items.pop_back() == null)', head) });
  assert.equal(inline.length, 1);
  assert.equal(inline[0].fix.edits, undefined);
  assert.equal(inline[0].fix.tier, 'manual');

  const files = { 'project.godot': projectGodot('4.3'), 'a.gd': script('assert(items.pop_back() == null)\nassert(items.pop_front() == null)', head) };
  const { first, second, after, leftovers } = fixFiles(files, { tiers: ['auto', 'review'] });
  assert.equal(first.applied.length, 2);
  assert.deepEqual(second.applied, []);
  assert.match(after['a.gd'], /var result = items\.pop_back\(\)\n\tassert\(result == null\)\n\tvar result2 = items\.pop_front\(\)\n\tassert\(result2 == null\)/);
  assert.deepEqual(leftovers.filter((f) => f.id === 'T014'), []);
});
