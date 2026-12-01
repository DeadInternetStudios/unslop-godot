// U001 says "this overlay is drawn over a button" from the scene alone, so it has to order
// controls the way the engine does. Each case below was built in the engine (4.2.2 and 4.7.2
// gave the same answer for all of them: tools/probes/layer-order.gd, and for the case on Ignore
// step D3 of tools/probes/pause-and-clicks.gd) and the engine said whether a click on the button
// reached it. The rule must speak exactly when the engine blocked.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, scanFiles } from './harness.mjs';

/**
 * A scene from nested pieces, in tree order. 'button' is a Button, 'overlay' a transparent
 * full-screen ColorRect on Stop; `{ layer: n, kids }` is a CanvasLayer, `{ node: kids }` a plain
 * Node, `{ control: kids }` a Control that lets clicks through, `{ overlay: kids }` an overlay
 * with children, `{ with: 'overlay', set: 'k = v' }` an overlay with one more property line.
 */
function sceneOf(pieces) {
  const out = ['[gd_scene format=3]', '', '[node name="Main" type="Node"]', ''];
  let n = 0;
  const fade = (parent, extra = []) => {
    out.push(`[node name="Fade${++n}" type="ColorRect" parent="${parent}"]`, 'anchors_preset = 15', 'anchor_right = 1.0', 'anchor_bottom = 1.0', 'color = Color(0, 0, 0, 0)', ...extra, '');
    return `${parent === '.' ? '' : `${parent}/`}Fade${n}`;
  };
  const add = (piece, parent) => {
    if (piece === 'button') {
      out.push(`[node name="Button${++n}" type="Button" parent="${parent}"]`, 'offset_right = 100.0', 'offset_bottom = 40.0', '');
    } else if (piece === 'overlay') {
      fade(parent);
    } else if (piece.with) {
      fade(parent, [piece.set]);
    } else if (piece.overlay) {
      const here = fade(parent);
      for (const kid of piece.overlay) add(kid, here);
    } else {
      const [type, name, extra] = piece.layer !== undefined
        ? ['CanvasLayer', 'Layer', [`layer = ${piece.layer}`]]
        : piece.control ? ['Control', 'Holder', ['mouse_filter = 2']] : ['Node', 'Group', []];
      const id = ++n;
      out.push(`[node name="${name}${id}" type="${type}" parent="${parent}"]`, ...extra, '');
      const here = `${parent === '.' ? '' : `${parent}/`}${name}${id}`;
      for (const kid of piece.layer !== undefined ? piece.kids : piece.control ?? piece.node) {
        if (kid === 'gap') out.push(`[node name="Gap${++n}" type="Node" parent="${here}"]`, '');
        else add(kid, here);
      }
    }
  };
  for (const piece of pieces) add(piece, '.');
  return out.join('\n');
}

const CASES = [
  // [what, pieces, did the engine keep the click from the button]
  ['same canvas, overlay after the button', ['button', 'overlay'], true],
  ['same canvas, overlay before the button', ['overlay', 'button'], false],
  ['overlay in a CanvasLayer after a button in the main canvas', ['button', { layer: 1, kids: ['overlay'] }], true],
  ['overlay in a CanvasLayer before a button in the main canvas', [{ layer: 1, kids: ['overlay'] }, 'button'], true],
  ['two layers with the same number, overlay layer first', [{ layer: 1, kids: ['overlay'] }, { layer: 1, kids: ['button'] }], false],
  ['two layers with the same number, overlay layer last', [{ layer: 1, kids: ['button'] }, { layer: 1, kids: ['overlay'] }], true],
  ['higher layer on the button, overlay first', [{ layer: 1, kids: ['overlay'] }, { layer: 2, kids: ['button'] }], false],
  ['higher layer on the overlay, overlay first', [{ layer: 2, kids: ['overlay'] }, { layer: 1, kids: ['button'] }], true],
  ['higher layer on the button, overlay last', [{ layer: 2, kids: ['button'] }, { layer: 1, kids: ['overlay'] }], false],
  ['higher layer on the overlay, overlay last', [{ layer: 1, kids: ['button'] }, { layer: 2, kids: ['overlay'] }], true],
  ['layer -1 button, overlay in the main canvas', [{ layer: -1, kids: ['button'] }, 'overlay'], true],
  ['layer 1 overlay, layer 0 button after it', [{ layer: 1, kids: ['overlay'] }, { layer: 0, kids: ['button'] }], true],
  ['overlay in a layer 0 after a button in the main canvas (the two tie, tree order decides)', ['button', { layer: 0, kids: ['overlay'] }], true],
  ['overlay in a layer 0 before a button in the main canvas', [{ layer: 0, kids: ['overlay'] }, 'button'], false],
  ['button in a layer 0, overlay in the main canvas after it', [{ layer: 0, kids: ['button'] }, 'overlay'], true],
  ['button in a layer 0, overlay in the main canvas before it', ['overlay', { layer: 0, kids: ['button'] }], false],
  ['tree order, not child index, picks between layers in different branches (button last in tree)', [{ node: ['gap', { layer: 1, kids: ['button'] }] }, { node: [{ layer: 1, kids: ['overlay'] }] }], true],
  ['tree order, not child index, picks between layers in different branches (overlay first in tree)', [{ node: ['gap', { layer: 1, kids: ['overlay'] }] }, { node: [{ layer: 1, kids: ['button'] }] }], false],
  ['controls in two branches, overlay branch last', [{ control: ['button'] }, { control: ['overlay'] }], true],
  ['controls in two branches, overlay branch first', [{ control: ['overlay'] }, { control: ['button'] }], false],
  ['button inside the overlay', [{ overlay: ['button'] }], false],
  ['overlay with a modulate alpha of 0', ['button', { with: 'overlay', set: 'modulate = Color(1, 1, 1, 0)' }], true],
  ['overlay with a self_modulate alpha of 0', ['button', { with: 'overlay', set: 'self_modulate = Color(1, 1, 1, 0)' }], true],
  ['overlay that is hidden', ['button', { with: 'overlay', set: 'visible = false' }], false],
  ['overlay on Pass', ['button', { with: 'overlay', set: 'mouse_filter = 1' }], true],
  ['overlay on Ignore', ['button', { with: 'overlay', set: 'mouse_filter = 2' }], false],
];

for (const [what, pieces, blocked] of CASES) {
  test(`U001 orders controls like the engine: ${what}`, () => {
    const run = scanFiles({ 'project.godot': projectGodot('4.3', 'main.tscn'), 'main.tscn': sceneOf(pieces) }, { only: ['U001'] });
    assert.deepEqual(run.internalErrors, []);
    assert.equal(run.findings.some((f) => f.id === 'U001'), blocked, blocked ? 'the engine blocked the click, so the rule must speak' : 'the engine let the click through, so the rule must be silent');
  });
}
