// Which name was meant: the helper that the "did you mean" lines of lookup, the scan and explain share.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lib } from './helpers.mjs';

const { editDistance, nearest, strongMatch } = await lib('util/distance.mjs');

test('an edit is a letter added, a letter left out, a letter changed, or two letters next to each other swapped', () => {
  assert.equal(editDistance('score', 'score'), 0);
  assert.equal(editDistance('scor', 'score'), 1);
  assert.equal(editDistance('scoore', 'score'), 1);
  assert.equal(editDistance('scare', 'score'), 1);
  assert.equal(editDistance('scroe', 'score'), 1, 'two letters swapped is one slip of the fingers');
  assert.equal(editDistance('ab', 'ba'), 1);
  assert.equal(editDistance('abc', 'cba'), 2);
  assert.equal(editDistance('', 'abc'), 3);
});

test('a swapped pair of letters is matched to the name it came from, and a name that is far off is not matched', () => {
  assert.deepEqual(nearest('scroe', ['score', 'speed', 'health']), ['score']);
  assert.deepEqual(nearest('helath', ['score', 'speed', 'health']), ['health']);
  assert.deepEqual(nearest('banana', ['score', 'speed', 'health']), []);
});

test('the same word in another case, with other underscores, or with a suffix is matched first', () => {
  assert.deepEqual(nearest('_on_Button_pressed', ['_on_button_pressed', '_on_button_down']), ['_on_button_pressed']);
  assert.deepEqual(nearest('Sprite', ['Sprite2D', 'Sprite3D', 'Node']).slice(0, 2), ['Sprite2D', 'Sprite3D']);
  assert.equal(strongMatch('Sprite', ['Sprite2D', 'Node']), 'Sprite2D');
  assert.equal(strongMatch('Sprite', ['Sprite2D', 'Sprite3D']), null, 'two fit equally well, so none is chosen');
});
