// Placing a path a script writes inside the project: relative paths, `res://` paths, and
// the `..` that climbs out of the project, which names no file of it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lib } from './helpers.mjs';

const { resolveResPath } = await lib('project/res-path.mjs');

test('a relative path is placed beside the script that names it', () => {
  assert.equal(resolveResPath('res://a/b.gd', 'c.gd'), 'res://a/c.gd');
  assert.equal(resolveResPath('res://a/b.gd', './c.gd'), 'res://a/c.gd');
  assert.equal(resolveResPath('res://a/b.gd', '../c.gd'), 'res://c.gd');
  assert.equal(resolveResPath('res://a/b.gd', 'sub/../c.gd'), 'res://a/c.gd');
});

test('a res:// path comes back in the form the project indexes files by', () => {
  assert.equal(resolveResPath('res://a/b.gd', 'res://x/y.gd'), 'res://x/y.gd');
  assert.equal(resolveResPath('res://a/b.gd', 'res://x/../y.gd'), 'res://y.gd');
  assert.equal(resolveResPath('res://a/b.gd', 'res://x//y.gd'), 'res://x/y.gd');
});

test('a path that climbs above the project root cannot be placed', () => {
  assert.equal(resolveResPath('res://main.gd', '../shared/util.gd'), null);
  assert.equal(resolveResPath('res://a/b.gd', '../../c.gd'), null);
  assert.equal(resolveResPath('res://a/b.gd', 'res://../c.gd'), null);
});

test('a uid and a relative path with no place stay unplaceable', () => {
  assert.equal(resolveResPath('res://a/b.gd', 'uid://abc123'), null);
  assert.equal(resolveResPath(null, 'c.gd'), null);
});
