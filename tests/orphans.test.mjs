// L001 follows one variable through a function: where it came from and what else is done with it.
// These cases are about that reading; the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixFiles, projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const scan = (files) => withProject({ 'project.godot': projectGodot('4.3'), ...files }, (project) => scanProject(project, { only: ['L001'] }).findings);
const body = (text) => `extends Control\n\n\nfunc clear() -> void:\n${text.split('\n').map((l) => `\t${l}`).join('\n')}\n`;

test('L001 judges each loop on its own when two of them use the same variable name', () => {
  const found = scan({ 'a.gd': body('for child in get_children():\n\tremove_child(child)\nfor child in $List.get_children():\n\tremove_child(child)\n\tchild.queue_free()') });
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 6);
});

test('L001 does not count a use of a variable that sits outside the loop that declares it', () => {
  const found = scan({ 'a.gd': body('for child in get_children():\n\tremove_child(child)\nvar child := Node.new()\nadd_child(child)') });
  assert.equal(found.length, 1);
});

test('L001 leaves nodes alone that did not come out of the tree, or that the function uses', () => {
  assert.deepEqual(scan({ 'a.gd': body('var node := Node.new()\nadd_child(node)\nremove_child(node)') }), []);
  assert.deepEqual(scan({ 'a.gd': body('for child in get_children():\n\tremove_child(child)\n\tchild.hide()') }), [], 'hiding it is something done with the node');
  assert.deepEqual(scan({ 'a.gd': body('for child in get_children():\n\tremove_child(child)\n\tprint(child.name)\n\tprint(child == null)') }).length, 1, 'looking at it is not');
  assert.deepEqual(scan({ 'a.gd': body('for child in get_children():\n\tremove_child(child)\n\tchild.position = Vector2.ZERO') }), [], 'setting a property is something done with the node too');
  assert.deepEqual(scan({ 'a.gd': body('var kept := []\nfor child in get_children():\n\tremove_child(child)\n\tkept.append(child)') }), []);
});

test('L001 does not speak for a function of the script that has the name of an engine method', () => {
  const own = scan({ 'a.gd': 'extends Control\n\nfunc get_children() -> Array:\n\treturn []\n\nfunc remove_child(node) -> void:\n\tpass\n\nfunc clear() -> void:\n\tfor child in get_children():\n\t\tremove_child(child)\n' });
  assert.deepEqual(own, []);
});

test('L001 skips a lambda, and a Godot 3 project', () => {
  assert.deepEqual(scan({ 'a.gd': body('var f = func():\n\tfor child in get_children():\n\t\tremove_child(child)') }), []);
  const godot3 = withProject({ 'project.godot': 'config_version=4\n\n[application]\n\nconfig/name="old"\n', 'a.gd': body('for child in get_children():\n\tremove_child(child)') }, (project) => scanProject(project, { only: ['L001'] }).findings);
  assert.deepEqual(godot3, []);
});

test('L001 puts queue_free() after the line, keeps a trailing comment where it was, and offers no edit for a one-line if', () => {
  const found = scan({ 'a.gd': body('for child in get_children():\n\tremove_child(child)  # drop it') });
  assert.equal(found[0].fix.edits[0].text, '\t\tchild.queue_free()\n');
  const inline = scan({ 'a.gd': body('for child in get_children():\n\tif child.visible: remove_child(child)') });
  assert.equal(inline.length, 1);
  assert.equal(inline[0].fix.tier, 'manual');
  assert.equal(inline[0].fix.edits, undefined);
});

test('L001 fixes a loop that empties a container by index, and a second run changes nothing', () => {
  const files = { 'project.godot': projectGodot('4.3'), 'a.gd': body('while get_child_count() > 0:\n\tremove_child(get_child(0))\nwhile get_child_count() > 0:\n\tremove_child(get_child(0))') };
  const { first, second, after, leftovers } = fixFiles(files, { tiers: ['auto', 'review'] });
  assert.equal(first.applied.length, 2);
  assert.deepEqual(second.applied, []);
  assert.match(after['a.gd'], /var removed = get_child\(0\)\n\t\tremove_child\(removed\)\n\t\tremoved\.queue_free\(\)[\s\S]*var removed2 = get_child\(0\)\n\t\tremove_child\(removed2\)\n\t\tremoved2\.queue_free\(\)/);
  assert.deepEqual(leftovers.filter((f) => f.id === 'L001'), []);
});
