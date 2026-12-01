// Y002: a RigidBody that is scaled.
//
// The physics engine moves a RigidBody2D or RigidBody3D and writes its transform back every step,
// without a scale. Measured on 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8-rc1 (tools/probes/scaled-bodies.gd,
// scaled-shapes.gd): a RigidBody2D with scale 2, 0.5, (2, 1) or (-1, 1) came to rest exactly where an
// unscaled one does, so its collision shapes were not scaled, and its scale read 1 again afterwards.
// A RigidBody3D did the same under GodotPhysics3D, which is what a project that does not choose
// uses on all of those versions. A scale on the CollisionShape node did resize the collision. A body
// the physics does not move keeps its scale: a RigidBody with Freeze on, a CharacterBody and a
// StaticBody all scale their shapes with the body. A mirror alone is not reported for a RigidBody3D:
// (-1, 1, 1) comes back as (-1, -1, -1), which is still a mirror.
//
// Jolt Physics (4.4 and later, chosen in Project Settings) is different: a RigidBody3D there keeps a
// uniform scale and scales its shapes with it, and a scale that differs by axis prints an error of its
// own. So the rule is quiet about 3D bodies in a project that selects Jolt.
//
// The rule speaks when it can see a scale on a body that is certainly a non-frozen RigidBody: in a
// scene file (a `scale` or a `transform` that scales, also one that a scene writes over an
// instanced scene) or in a script, on `self` when the script extends a RigidBody, or on a receiver
// whose type is known from an annotation, a node path in the scenes the script is attached to, or
// a scene it loads and instances.

import { propertyOf } from '../project/scene-tree.mjs';
import { defineRule } from './registry.mjs';
import { backtick, calleeOf, classDocsUrl, declarationFor, isTestFile, livePlacesOf, loadedScene, nodePathOf, unwrap } from './util.mjs';

const BODIES = new Set(['RigidBody2D', 'RigidBody3D']);

/** True when the project picks Jolt Physics for 3D (`physics/3d/physics_engine`); anything else, or nothing, is GodotPhysics3D on every version measured. */
const usesJolt = (ctx) => /jolt/i.test(ctx.project.config.setting('physics', '3d/physics_engine') ?? '');

/** Does the scale of this kind of body get thrown away in this project? */
const discardsScale = (ctx, type) => type === 'RigidBody2D' || !usesJolt(ctx);

/** How far from 1 a scale may be before the engine's own editor warning speaks, and so before this does. */
const TOLERANCE = 0.05;

/** The numbers inside `Vector2(...)`, `Transform3D(...)` and the like, or null when the text is anything else. */
function constructor(raw) {
  const m = /^(Vector2|Vector3|Transform2D|Transform3D)\(([^()]*)\)$/.exec(raw.trim());
  if (!m) return null;
  const n = m[2].split(',').map((x) => Number(x.trim()));
  return n.every(Number.isFinite) ? { name: m[1], n } : null;
}

/**
 * The scale a scene value stands for: the components of a vector, or the lengths of the axes of a
 * transform (negative all round when the transform mirrors, as the engine counts). Null when the
 * value is not one of those.
 */
function scaleOf(raw) {
  const c = constructor(raw);
  if (!c) return null;
  const { name, n } = c;
  if (name === 'Vector2' && n.length === 2) return n;
  if (name === 'Vector3' && n.length === 3) return n;
  if (name === 'Transform2D' && n.length === 6) {
    const det = n[0] * n[3] - n[1] * n[2];
    return [Math.hypot(n[0], n[1]), (det < 0 ? -1 : 1) * Math.hypot(n[2], n[3])];
  }
  if (name === 'Transform3D' && n.length === 12) { // three rows of the basis, then the origin
    const det = n[0] * (n[4] * n[8] - n[5] * n[7]) - n[1] * (n[3] * n[8] - n[5] * n[6]) + n[2] * (n[3] * n[7] - n[4] * n[6]);
    const sign = det < 0 ? -1 : 1;
    return [Math.hypot(n[0], n[3], n[6]), Math.hypot(n[1], n[4], n[7]), Math.hypot(n[2], n[5], n[8])].map((x) => sign * x);
  }
  return null;
}

/** 'scaled' when a size is not 1, 'mirrored' when only a sign differs, null for a scale of 1 or a value that cannot be read. */
function kindOf(scale) {
  if (!scale) return null;
  if (scale.some((x) => Math.abs(Math.abs(x) - 1) > TOLERANCE)) return 'scaled';
  return scale.some((x) => x < 0) ? 'mirrored' : null;
}

const round = (x) => Number(x.toFixed(3));
const show = (scale) => `(${scale.map(round).join(', ')})`;

/** The collision shape nodes directly below a body, for the advice. */
function shapesOf(node) {
  return [...node.children.values()].filter((c) => /^Collision(?:Shape|Polygon)[23]D$/.test(c.type ?? '')).map((c) => c.name);
}

/** What to do instead, in the words of the engine class that is in play. */
function advice(type, shapes) {
  const d = type.endsWith('3D') ? '3D' : '2D';
  const shape = shapes.length ? shapes.map(backtick).join(' and ') : `its Collision${d === '3D' ? 'Shape3D' : 'Shape2D'}`;
  const picture = d === '3D' ? 'mesh' : 'sprite';
  const sizes = d === '3D' ? 'a BoxShape3D has `size`, a SphereShape3D has `radius`' : 'a RectangleShape2D has `size`, a CircleShape2D has `radius`';
  return `Leave the body at scale 1 and scale what it is made of: ${shape} (its Scale, or the size of the shape itself: ${sizes}) and the ${picture}, by the same amount. A mirrored body needs the ${picture} flipped, not the body. A body that you move yourself (${d === '3D' ? 'CharacterBody3D' : 'CharacterBody2D'}) or a frozen one keeps its scale.`;
}

const isFrozen = (raw) => raw?.trim() === 'true';

/** The scene value that scales a node, `{ given, kind, scale }`, or null. */
function scaleGiven(node) {
  for (const key of ['scale', 'transform']) {
    const given = propertyOf(node, key);
    if (!given) continue;
    const scale = scaleOf(given.raw);
    const kind = kindOf(scale);
    if (kind) return { given, kind, scale };
  }
  return null;
}

// ---- scripts --------------------------------------------------------------------------------

/** Does the script ever turn Freeze on for a body? Then it may be frozen where it scales. */
function freezesAnything(ctx) {
  return ctx.scan.memo(`freezes:${ctx.file.res}`, () =>
    ctx.nodes('Assign').some((a) => (a.target.type === 'Name' || a.target.type === 'Attr') && a.target.name === 'freeze')
    || ctx.nodes('Call').some((c) => calleeOf(c).name === 'set_freeze_enabled'));
}

/** The RigidBody type a type annotation names, when it is certain, else null. */
function bodyTypeOf(ctx, t) {
  if (t?.k !== 'inst' || t.weak) return null;
  let native = t.name;
  if (t.model) {
    const chain = ctx.resolver.chain(t.model);
    if (!chain.complete) return null;
    native = chain.native;
  }
  return BODIES.has(native) ? native : null;
}

/** The body a node path stands for in every scene the script is attached to: `{ type, frozen }`, or null when any copy is not one. */
function bodyAt(ctx, path) {
  const places = livePlacesOf(ctx, ctx.file);
  if (!places.length) return null;
  let type = null;
  let frozen = false;
  for (const place of places) {
    const hit = ctx.project.trees.resolve(place.node, path);
    const node = hit.node;
    if (!node || !BODIES.has(node.type) || (type && node.type !== type)) return null;
    type = node.type;
    if (isFrozen(propertyOf(node, 'freeze')?.raw)) frozen = true;
  }
  return { type, frozen };
}

/** True when something other than the declaration writes the variable, so what it was set to may not be what it holds. */
function reassigned(ctx, name) {
  return ctx.nodes('Assign').some((a) => a.target.type === 'Name' && a.target.name === name);
}

/**
 * What a receiver is when it is certainly a RigidBody2D or RigidBody3D: `{ type, frozen }`, else null.
 * It is one when the script extends one (no receiver, or `self`), when its type says so (an annotation
 * or `as`), when it is a node path that is one in every scene the script is attached to, or a copy of
 * a scene whose root is one.
 */
function bodyOf(ctx, recv, depth = 0) {
  if (depth > 2) return null;
  if (!recv || recv.type === 'Self') {
    const chain = ctx.resolver.chain(ctx.model);
    if (!chain.complete || !BODIES.has(chain.native)) return null;
    const places = livePlacesOf(ctx, ctx.file);
    return { type: chain.native, frozen: places.some((p) => isFrozen(propertyOf(p.node, 'freeze')?.raw)) };
  }
  const typed = bodyTypeOf(ctx, recv._t);
  if (typed) return { type: typed, frozen: false };
  const e = unwrap(recv);
  if (e.type === 'Name') {
    const local = declarationFor(e, e.name);
    const decl = local ? local.decl : ctx.model.vars.get(e.name);
    if (decl?.type !== 'VarDecl' || !decl.init || decl.isStatic || reassigned(ctx, e.name)) return null;
    return bodyOf(ctx, decl.init, depth + 1);
  }
  const path = nodePathOf(ctx, e);
  if (path !== null) return bodyAt(ctx, path);
  if (e.type === 'Call') {
    const c = calleeOf(e);
    if (c.name !== 'instantiate' || !c.recv) return null;
    const res = loadedScene(ctx, c.recv);
    const root = res ? ctx.project.trees.tree(res).root : null;
    return root && BODIES.has(root.type) && !root.unknown ? { type: root.type, frozen: isFrozen(propertyOf(root, 'freeze')?.raw) } : null;
  }
  return null;
}

/** True for a value that leaves the scale at 1: `Vector2.ONE`, `Vector2(1, 1)`, `1`. */
function isOne(e) {
  if (!e) return false;
  if (e.type === 'Literal') return (e.kind === 'int' || e.kind === 'float') && Number(e.raw.replaceAll('_', '')) === 1;
  if (e.type === 'Attr') return e.name === 'ONE' && e.obj.type === 'Name' && /^Vector[23]$/.test(e.obj.name);
  return e.type === 'Call' && e.callee.type === 'Name' && /^Vector[23]$/.test(e.callee.name) && e.args.length > 0 && e.args.every(isOne);
}

/** True for a value that only mirrors: `-1`, `Vector3(-1, 1, 1)`, `-Vector3.ONE`. */
function isMirror(e) {
  if (!e) return false;
  if (e.type === 'Unary' && e.op === '-') return isOne(e.arg);
  if (e.type === 'Call' && e.callee.type === 'Name' && /^Vector[23]$/.test(e.callee.name) && e.args.length > 0) return e.args.every((a) => isOne(a) || isMirror(a));
  return false;
}

/**
 * The scale a statement writes: `{ recv, text, value }` for `x.scale = v`, `x.scale *= v`,
 * `x.scale.y = v`, `x.set_scale(v)` and `x.apply_scale(v)` (`recv` is null for `self`), else null.
 */
function scaleWrite(ctx, node) {
  if (node.type === 'Assign') {
    let t = node.target;
    if (t.type === 'Attr' && ['x', 'y', 'z'].includes(t.name) && (t.obj.type === 'Name' || t.obj.type === 'Attr') && t.obj.name === 'scale') t = t.obj; // scale.x = -1
    if ((t.type !== 'Name' && t.type !== 'Attr') || t.name !== 'scale') return null;
    if (t.type === 'Name') {
      if (declarationFor(t, 'scale') || ctx.resolver.lookupMember(node._cls ?? ctx.model, 'scale').source !== 'native') return null; // a variable of the script's own
      return { recv: null, text: ctx.text(node.target), value: node.value };
    }
    return { recv: t.obj, text: ctx.text(node.target), value: node.value };
  }
  if (node.type !== 'Call') return null;
  const c = calleeOf(node);
  return (c.name === 'set_scale' || c.name === 'apply_scale') && node.args.length === 1 ? { recv: c.recv, text: c.name, value: node.args[0], call: true } : null;
}

function checkScripts(ctx, rule) {
  const { file, model } = ctx;
  if (ctx.project.config.isGodot3 || file.thirdParty || isTestFile(file.rel) || model.flags.tool) return;
  if (!file.src.includes('scale')) return;
  if (freezesAnything(ctx)) return;
  const sites = new Map(); // receiver text + function -> the writes, so a loop of them is one finding
  for (const node of [...ctx.nodes('Assign'), ...ctx.nodes('Call')]) {
    const w = scaleWrite(ctx, node);
    if (!w || isOne(w.value)) continue;
    const body = bodyOf(ctx, w.recv);
    if (!body || body.frozen || !discardsScale(ctx, body.type)) continue;
    if (body.type === 'RigidBody3D' && isMirror(w.value)) continue; // the engine keeps a mirror in 3D
    const key = `${w.recv ? ctx.text(w.recv) : 'self'}@${node._fn?.name ?? ''}`;
    if (!sites.has(key)) sites.set(key, { body, recv: w.recv, writes: [] });
    sites.get(key).writes.push({ node, w });
  }
  for (const { body, recv, writes } of sites.values()) {
    writes.sort((a, b) => a.node.s - b.node.s);
    const { node, w } = writes[0];
    const who = recv && recv.type !== 'Self' ? backtick(ctx.text(recv)) : 'This script';
    const more = writes.length > 1 ? ` The same body is scaled on line${writes.length > 2 ? 's' : ''} ${writes.slice(1).map(({ node: n }) => file.position(n.s).line).join(', ')} too.` : '';
    const isOwn = !recv || recv.type === 'Self';
    ctx.report(rule, {
      s: node.s, e: node.e,
      message: `${backtick(w.call ? ctx.text(node) : ctx.text(node).split('\n')[0])} does not last: ${isOwn ? 'this script extends' : `${who} is`} a ${body.type}, and Godot throws away the scale of a ${body.type} (it is back to 1 once the physics runs) and never scales its collision shapes, so the picture and the collision stop matching.${more}`,
      fix: { tier: 'manual', note: advice(body.type, []) },
      confidence: 'high',
      facts: { body: body.type, receiver: isOwn ? 'self' : ctx.text(recv), lines: writes.map(({ node: n }) => file.position(n.s).line) },
      docs: [classDocsUrl(ctx.target, body.type)],
    });
  }
}

// ---- scenes ---------------------------------------------------------------------------------

function checkScenes(ctx, rule) {
  const { file, project } = ctx;
  if (!file.isScene || file.thirdParty || project.config.isGodot3) return;
  const root = project.trees.tree(file.res).root;
  if (!root) return;
  for (const node of [root, ...root.descendants()]) {
    if (!BODIES.has(node.type) || !discardsScale(ctx, node.type)) continue;
    const found = scaleGiven(node);
    if (!found || found.given.scene !== file.res) continue; // an instanced scene that writes it is judged in its own file
    if (isFrozen(propertyOf(node, 'freeze')?.raw)) continue;
    const { given, kind, scale } = found;
    if (kind === 'mirrored' && node.type === 'RigidBody3D') continue; // the engine keeps a mirror in 3D, on every axis
    const what = kind === 'mirrored' ? `a mirrored scale ${show(scale)}` : `a scale of ${show(scale)}`;
    ctx.report(rule, {
      s: given.s, e: given.e,
      message: `${backtick(node.name)} is a ${node.type} with ${what}, and Godot throws away the scale of a ${node.type} (it is back to 1 once the physics runs) and never scales its collision shapes, so the picture and the collision stop matching.`,
      fix: { tier: 'manual', note: advice(node.type, shapesOf(node)) },
      confidence: 'high',
      facts: { body: node.type, node: node.name, scale },
      docs: [classDocsUrl(ctx.target, node.type)],
    });
  }
}

defineRule({
  id: 'Y002',
  family: 'Y',
  title: 'A RigidBody that is scaled',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  languages: ['gdscript', 'scene'],
  summary: 'A RigidBody2D or RigidBody3D with a scale (in the scene or set from code): the physics engine resets its scale to 1 and never scales its collision shapes, so the picture shows one size and the collision is another. Scale the collision shape and the picture instead.',
  why: 'A RigidBody is moved by the physics engine, which writes the body\'s transform back every step and keeps no scale. Measured on 4.2.2 and 4.7.2 with GodotPhysics: a RigidBody2D or RigidBody3D given scale 2, 0.5, (2, 1) or (-1, 1) came to rest exactly where an unscaled one does, so its collision shapes were not scaled, and its scale read 1 again afterwards. So a sprite you scaled to make a ball bigger shrinks back while the collision stays the size it was, and a RigidBody2D mirrored with `scale.x = -1` is back to facing one way. (A RigidBody3D at (-1, 1, 1) came back as (-1, -1, -1), which is still a mirror, so a mirror alone is not reported in 3D.) A scale on the CollisionShape node did resize the collision: a sphere under a scale of 2 rested twice as high. A body the physics does not move keeps its scale: a RigidBody with Freeze on, a CharacterBody and a StaticBody all scale their shapes with the body. A sphere shape node stretched on one axis (1, 2, 1) under a RigidBody3D was treated as unscaled, so scale spheres and capsules by the same amount on every axis. The 2D numbers were the same on 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8-rc1, and so were the 3D numbers of a project that leaves Physics > 3D > Physics Engine on its default (GodotPhysics3D). With Jolt Physics selected (4.4 and later), a RigidBody3D keeps a uniform scale and scales its shapes with it (a sphere of radius 1 at scale 2 rested at y=2.0), so the rule stays quiet about 3D bodies there; a scale that differs by axis prints "not supported by Jolt Physics for this shape/body" instead. The rule speaks only about a body that is certainly a RigidBody and not frozen, and about a scale that is not 1: a scene with `scale` or `transform` on such a node, and a script that writes `scale` on it.',
  check: checkScripts,
  checkScene: checkScenes,
});
