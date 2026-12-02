// Y001: collision layers written as numbers the engine reads differently.
//
// `collision_layer` and `collision_mask` are bitmasks: `3` sets layers 1 and 2, `4` sets layer 3.
// The helpers `set_collision_layer_value(n, on)` take a layer number from 1 to 32 instead.
// Measured on 4.2.2 and 4.7.2 (tools/probes/layer-value.gd): `collision_layer = 3` reads back as
// layers [1, 2] and `= 4` as [3]; a layer number of 0 or 33 prints "Collision layer number must be
// between 1 and 32 inclusive." and changes nothing, so a loop that counts from 0 fails on its
// first round.

import { defineRule } from './registry.mjs';
import { backtick, calleeOf, classDocsUrl, docsUrl, joinList } from './util.mjs';

const BITMASKS = new Set(['collision_layer', 'collision_mask']);
const LAYER_HELPERS = new Set(['set_collision_layer_value', 'get_collision_layer_value', 'set_collision_mask_value', 'get_collision_mask_value']);
const LAYERS_AND_MASKS = 'tutorials/physics/physics_introduction.html#collision-layers-and-masks';

/** The value of a decimal integer literal (`12`, `1_000`), or null for anything else: hex, binary, a float, an expression. */
function decimal(e) {
  if (e?.type !== 'Literal' || e.kind !== 'int' || !/^\d[\d_]*$/.test(e.raw)) return null;
  return Number(e.raw.replaceAll('_', ''));
}

/** The layer numbers a bitmask turns on, lowest first. */
const layersOf = (n) => Array.from({ length: 32 }, (_, i) => i + 1).filter((layer) => Math.floor(n / 2 ** (layer - 1)) % 2 === 1);

/** True for 15, 31, 63 ... 4294967295: every layer up to some number, the usual way to say "everything". */
const allOnes = (n) => n >= 15 && Number.isInteger(Math.log2(n + 1));

/** What the project calls a layer in Project Settings > Layer Names, in either physics space. */
function layerName(ctx, n) {
  const names = ctx.project.config.layerNames ?? {};
  return names[`2d_physics/layer_${n}`] || names[`3d_physics/layer_${n}`] || null;
}

const hasLayerNames = (ctx) => Object.keys(ctx.project.config.layerNames ?? {}).some((k) => /^[23]d_physics\//.test(k));

/** True when `name` on this receiver is the engine's property or method, not something the script defines under that name. */
function isEngine(ctx, recvExpr, call, name) {
  if (!recvExpr || recvExpr.type === 'Self') return ctx.resolver.lookupMember(call._cls ?? ctx.model, name).source !== 'script';
  const t = recvExpr._t;
  return !(t?.k === 'inst' && t.model && t.model.own(name));
}

defineRule({
  id: 'Y001',
  family: 'Y',
  title: 'A collision layer written as a number the engine reads differently',
  severity: 'warning',
  confidence: 'medium',
  tier: 'manual',
  languages: ['gdscript'],
  summary: '`collision_layer = 3` is a bitmask (layers 1 and 2), not "layer 3"; the layer helpers take a number from 1 to 32, so `set_collision_layer_value(0, true)` is an error and a loop that starts at 0 fails on its first round.',
  why: 'The properties `collision_layer` and `collision_mask` hold a bitmask: layer 1 is the value 1, layer 2 is 2, layer 3 is 4, layer 4 is 8. A plain number that is not a power of two turns on several layers at once: `3` is layers 1 and 2. Code written as if the number were a layer number puts the body on the wrong layers and nothing complains; it only fails to collide or to be seen.\n\nThe helpers `set_collision_layer_value(n, true)` and `set_collision_mask_value(n, true)` take the layer number instead, counted from 1 to 32: a 0 or a 33 prints "Collision layer number must be between 1 and 32 inclusive." and changes nothing. Measured on 4.2 and 4.7: `collision_layer = 3` reads back as layers 1 and 2, `= 4` as layer 3, and the helpers refuse 0 and 33. A bitmask of several layers is also a normal thing to write, so a number is reported only when it is between 3 and 32, is not a power of two, and the project gives no sign that the layers it sets belong together.',
  check(ctx, rule) {
    if (ctx.project.config.isGodot3) return;

    // `collision_layer = 3`
    for (const node of ctx.nodes('Assign')) {
      if (node.op !== '=') continue;
      const t = node.target;
      if ((t.type !== 'Name' && t.type !== 'Attr') || !BITMASKS.has(t.name)) continue;
      const n = decimal(node.value);
      if (n === null || n < 3 || n > 32 || (n & (n - 1)) === 0 || allOnes(n)) continue;
      if (!isEngine(ctx, t.type === 'Attr' ? t.obj : null, node, t.name)) continue;
      const layers = layersOf(n);
      const named = hasLayerNames(ctx);
      const numberName = layerName(ctx, n);
      const bitsNamed = named && layers.every((l) => layerName(ctx, l));
      if (bitsNamed && !numberName) continue; // every layer it sets has a name of its own: written on purpose
      const proof = numberName && !bitsNamed ? ` The project names layer ${n} ${backtick(numberName)}, which suggests layer ${n} was meant.` : '';
      const what = t.name === 'collision_layer' ? 'puts the body on' : 'makes it look for';
      ctx.report(rule, {
        s: node.s, e: node.e,
        message: `${backtick(`${t.type === 'Attr' ? ctx.text(t) : t.name} = ${n}`)} is a bitmask, not a layer number: it ${what} layers ${joinList(layers.map(String))}, not layer ${n}.${proof}`,
        fix: {
          tier: 'manual',
          note: `If layers ${joinList(layers.map(String))} together is what you want, write it so it reads that way (${backtick(`0b${n.toString(2)}`)}). If you meant layer ${n}, use ${backtick(`set_${t.name}_value(${n}, true)`)} (after ${backtick(`${t.name} = 0`)} to clear the others), or the value ${backtick(String(2 ** (n - 1)))}.`,
        },
        confidence: numberName && !bitsNamed ? 'high' : 'medium',
        facts: { property: t.name, value: n, layers },
        docs: [docsUrl(ctx.target, LAYERS_AND_MASKS)],
      });
    }

    // `set_collision_layer_value(0, true)`, and a loop that counts from 0 into it
    for (const call of ctx.nodes('Call')) {
      const c = calleeOf(call);
      if (!LAYER_HELPERS.has(c.name) || !call.args.length || !isEngine(ctx, c.recv, call, c.name)) continue;
      const arg = call.args[0];
      const n = arg.type === 'Unary' && arg.op === '-' ? (decimal(arg.arg) === null ? null : -decimal(arg.arg)) : decimal(arg);
      if (n !== null && (n < 1 || n > 32)) {
        ctx.report(rule, {
          s: call.s, e: call.e,
          severity: 'error',
          confidence: 'high',
          message: `${backtick(ctx.text(call))} is out of range: layers are numbered from 1 to 32, so ${backtick(String(n))} is refused (the engine prints "Collision layer number must be between 1 and 32 inclusive.") and nothing changes.`,
          fix: { tier: 'manual', note: `Count layers from 1: the first layer is ${backtick('1')}. If the number came from a bitmask, assign it to ${backtick(c.name.includes('layer') ? 'collision_layer' : 'collision_mask')} instead.` },
          facts: { method: c.name, layer: n },
          docs: [docsUrl(ctx.target, LAYERS_AND_MASKS), classDocsUrl(ctx.target, 'CollisionObject2D', `class-collisionobject2d-method-${c.name.replaceAll('_', '-')}`)],
        });
        continue;
      }
      if (arg.type !== 'Name') continue;
      const loop = enclosingCountingLoop(arg);
      if (!loop) continue;
      ctx.report(rule, {
        s: call.s, e: call.e,
        severity: 'error',
        confidence: 'high',
        message: `${backtick(ctx.text(call))} gets ${backtick(arg.name)} as the layer number, and the loop counts from 0: the first round passes ${backtick('0')}, which the engine refuses ("Collision layer number must be between 1 and 32 inclusive.").`,
        fix: {
          tier: 'review',
          note: `Layers start at 1: pass ${backtick(`${arg.name} + 1`)}, or count from 1 with ${backtick(`range(1, 33)`)}.`,
          edits: [{ s: arg.s, e: arg.e, text: `${arg.name} + 1` }],
        },
        facts: { method: c.name, loopVariable: arg.name },
        docs: [docsUrl(ctx.target, LAYERS_AND_MASKS)],
      });
    }
  },
});

/** The `for` loop that counts up from 0 and declares `name` (the node is a use of it), or null. */
function enclosingCountingLoop(use) {
  for (let n = use._p; n && n.type !== 'FuncDecl'; n = n._p) {
    if (n.type !== 'For' || n.varName !== use.name) continue;
    if (!n.body.some((s) => contains(s, use))) continue;
    const it = n.iter;
    if (decimal(it) !== null && decimal(it) >= 1) return n; // for i in 32
    if (it.type === 'Call' && it.callee.type === 'Name' && it.callee.name === 'range') {
      const [a, b] = it.args;
      if (it.args.length === 1 && decimal(a) !== null && decimal(a) >= 1) return n; // range(32)
      if (it.args.length >= 2 && decimal(a) === 0 && decimal(b) !== null && decimal(b) >= 1) return n; // range(0, 32)
    }
    return null;
  }
  return null;
}

function contains(node, target) {
  for (let n = target; n; n = n._p) if (n === node) return true;
  return false;
}
