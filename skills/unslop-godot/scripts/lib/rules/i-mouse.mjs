// I004: the mouse position in the wrong space.
//
// `get_viewport().get_mouse_position()` is a point in the window. A node in the world needs a point
// in the world, and a Camera2D moves the world under the window, so the two differ as soon as there
// is a camera. `get_global_mouse_position()` on a CanvasItem gives the world point. Measured on
// 4.2.2 and 4.7.2 (tools/probes/mouse-space.gd): with a Camera2D at (500, 300) the world point under
// the corner of a 64x64 window is (468, 268) while the viewport says (0, 0); without a camera the
// two agree.
//
// The rule speaks only when the number is used as a world position (aimed at, moved to, measured
// from a position), in a 2D script that is not interface, in a project that has a Camera2D.

import { defineRule } from './registry.mjs';
import { attachmentsOf, backtick, calleeOf, classDocsUrl, declarationFor, docsUrl } from './util.mjs';

/** Things only a world position makes sense for. */
const WORLD = /\b(?:global_position|position|look_at|direction_to|distance_to|distance_squared_to|angle_to_point|get_angle_to|to_local|to_global|move_toward)\b/;

/** True when the project has a Camera2D in a scene or makes one in code. */
function hasCamera(scan) {
  return scan.memo('camera2d', () => {
    const { project } = scan;
    for (const scene of project.ownScenes()) {
      if (!scene.isScene) continue;
      for (const node of scene.parsed.nodes) {
        if (node.type && (node.type === 'Camera2D' || project.facts.isSubclassOf(node.type, 'Camera2D'))) return true;
      }
    }
    return project.ownScripts().some((file) => /\bCamera2D\.new\(/.test(file.src));
  });
}

/** The text a use of a value is read in: the condition it sits in, or the whole simple statement, never a block under it. */
function useText(ctx, node) {
  for (let n = node; n._p && n.type !== 'FuncDecl'; n = n._p) {
    const p = n._p;
    if ((p.type === 'Branch' || p.type === 'While') && p.cond === n) return ctx.text(n);
    if (p.type === 'For' && p.iter === n) return ctx.text(n);
    if (Array.isArray(p.body) && p.body.includes(n)) return ctx.text(n);
  }
  return ctx.text(node);
}

/** The statement the call is part of, when it is a plain `var x = ...` of a local: that declaration. */
function localDeclared(call) {
  const p = call._p;
  return p?.type === 'VarDecl' && p.local && p.init === call ? p : null;
}

/** True when the value of the call is used as a world position: directly, or through the one local it was put in. */
function usedAsWorldPoint(ctx, call) {
  if (WORLD.test(useText(ctx, call))) return true;
  const decl = localDeclared(call);
  if (!decl) return false;
  return ctx.nodes('Name').some((use) => use._fn === call._fn && use.name === decl.name && use.s >= decl.e && declarationFor(use, use.name)?.decl === decl && WORLD.test(useText(ctx, use)));
}

defineRule({
  id: 'I004',
  family: 'I',
  title: 'The mouse position is read in window coordinates and used as a world position',
  severity: 'warning',
  confidence: 'medium',
  tier: 'review',
  languages: ['gdscript'],
  summary: '`get_viewport().get_mouse_position()` is a point in the window; a 2D node that aims at it or moves to it lands in the wrong place as soon as the project has a Camera2D. `get_global_mouse_position()` is the point in the world.',
  why: 'The viewport reports the mouse in window coordinates: the top left corner is (0, 0) whatever the game shows. A Camera2D moves and scales the world under the window, so a point in the window is not the point of the world that is under it.\n\nMeasured on 4.2 and 4.7: with a Camera2D at (500, 300), the world point under the corner of a 64 by 64 window is (468, 268) while the viewport says (0, 0); with no camera the two agree, which is why the mistake only shows once the game scrolls. A CanvasItem has `get_global_mouse_position()` for the world point and `get_local_mouse_position()` for the point in its own space. Window coordinates are right for code that works with the screen itself (edge scrolling, a cursor drawn on a CanvasLayer, ray casts from a 3D camera), so the rule only reports a point used as a position in the world.',
  check(ctx, rule) {
    if (ctx.project.config.isGodot3 || !hasCamera(ctx.scan)) return;
    const chain = ctx.resolver.chain(ctx.model);
    const base = chain.native;
    if (!base || !ctx.facts.isSubclassOf(base, 'CanvasItem') || ctx.facts.isSubclassOf(base, 'Control')) return;
    if (ctx.resolver.lookupMember(ctx.model, 'get_global_mouse_position').source === 'script') return;
    let places;
    for (const call of ctx.nodes('Call')) {
      const c = calleeOf(call);
      if (c.name !== 'get_mouse_position' || c.recv?.type !== 'Call' || call._cls !== ctx.model || call._lambda) continue;
      const via = calleeOf(c.recv);
      if (via.name !== 'get_viewport' || (via.recv && via.recv.type !== 'Self') || c.recv.args.length) continue;
      if (!usedAsWorldPoint(ctx, call)) continue;
      places ??= attachmentsOf(ctx, ctx.file);
      // A node on a CanvasLayer is not moved by the camera: its window coordinates are the right ones.
      if (places.some((place) => { for (let n = place.node.parent; n; n = n.parent) if (n.type === 'CanvasLayer') return true; return false; })) continue;
      ctx.report(rule, {
        s: call.s, e: call.e,
        message: `${backtick(ctx.text(call))} is a point in the window, but it is used as a position in the world, and this project has a Camera2D that moves the world under the window: the node ends up where the camera is not looking.`,
        fix: { tier: 'review', note: `Use ${backtick('get_global_mouse_position()')} for the point in the world (${backtick('get_local_mouse_position()')} for the point in this node's own space).`, edits: [{ s: call.s, e: call.e, text: 'get_global_mouse_position()' }] },
        docs: [classDocsUrl(ctx.target, 'CanvasItem', 'class-canvasitem-method-get-global-mouse-position'), docsUrl(ctx.target, 'tutorials/2d/2d_transforms.html')],
      });
    }
  },
});
