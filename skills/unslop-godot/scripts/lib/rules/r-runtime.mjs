// R001: physics state changed inside a physics signal handler.

import { defineRule } from './registry.mjs';
import { calleeOf } from './util.mjs';
import { walk } from '../gdscript/parser.mjs';
import { dict } from '../util/dict.mjs';

const tick = (s) => `\`${s}\``;

const PHYSICS_SIGNALS = new Set([
  'body_entered', 'body_exited', 'area_entered', 'area_exited',
  'body_shape_entered', 'body_shape_exited', 'area_shape_entered', 'area_shape_exited',
]);
const HANDLER_NAME = /^_on_(?:.*_)?(?:body|area)(?:_shape)?_(?:entered|exited)$/;
const STATE_PROPS = new Set(['monitoring', 'monitorable']);
const SHAPE_TYPES = ['CollisionShape2D', 'CollisionShape3D', 'CollisionPolygon2D', 'CollisionPolygon3D'];

/** Names of functions (and inline lambdas) connected to a physics signal in this script. */
function connectedHandlers(ctx) {
  const names = new Set();
  const lambdas = new Set();
  for (const call of ctx.nodes('Call')) {
    const c = call.callee;
    if (c.type !== 'Attr' || c.name !== 'connect') continue;
    let signal = null;
    let handlerArg;
    if (c.obj.type === 'Attr' && PHYSICS_SIGNALS.has(c.obj.name)) { signal = c.obj.name; handlerArg = call.args[0]; }
    else if (call.args[0]?.type === 'Literal' && call.args[0].kind !== 'int' && PHYSICS_SIGNALS.has(call.args[0].value)) { signal = call.args[0].value; handlerArg = call.args[1]; }
    else if (c.obj.type === 'Name' && PHYSICS_SIGNALS.has(c.obj.name)) { signal = c.obj.name; handlerArg = call.args[0]; }
    if (!signal || !handlerArg) continue;
    let h = handlerArg;
    if (h.type === 'Call' && h.callee.type === 'Attr' && h.callee.name === 'bind') h = h.callee.obj;
    if (h.type === 'Call' && h.callee.type === 'Name' && h.callee.name === 'Callable' && h.args[1]?.type === 'Literal') names.add(h.args[1].value);
    else if (h.type === 'Name') names.add(h.name);
    else if (h.type === 'Attr' && h.obj.type === 'Self') names.add(h.name);
    else if (h.type === 'Lambda') lambdas.add(h);
  }
  return { names, lambdas };
}

function looksLikeCollisionShape(ctx, recv) {
  const t = recv._t;
  if (t?.k === 'inst' && SHAPE_TYPES.some((s) => ctx.facts.isSubclassOf(t.name, s))) return true;
  if (t?.k === 'inst' && !t.fromPath && t.name !== 'Node') return false;
  const text = recv.type === 'NodePath' || recv.type === 'Unique' ? recv.raw : recv.type === 'Name' ? recv.name : recv.type === 'Attr' ? recv.name : '';
  return /collision|shape/i.test(text) && !/button|label|disabled/i.test(text);
}

const SETTERS = dict({ set_monitoring: 'monitoring', set_monitorable: 'monitorable', set_disabled: 'disabled' });

/**
 * A statement in a handler that changes physics state: `monitoring = x`, `area.monitorable = x`,
 * `shape.disabled = x` or the matching `set_*` call. Returns what to report, or null.
 */
function physicsChange(ctx, node) {
  if (node.type === 'Assign' && node.op === '=') {
    const t = node.target;
    const prop = t.type === 'Attr' || t.type === 'Name' ? t.name : null;
    if (!prop || !(STATE_PROPS.has(prop) || prop === 'disabled')) return null;
    const recv = t.type === 'Attr' ? t.obj : null;
    let ok;
    if (prop === 'disabled') ok = !!recv && looksLikeCollisionShape(ctx, recv);
    else if (recv) {
      const t = recv._t;
      const guess = t?.k === 'inst' && (t.weak || t.fromPath || t.name === 'Node'); // `$Area2D`, `get_node("Area2D")`: the node's class is only a guess
      ok = guess || !(t?.k === 'inst' && t.name && ctx.facts.hasClass(t.name) && !ctx.facts.resolve(t.name, prop));
    }
    else ok = t._ref?.kind === 'member';
    if (!ok) return null;
    const value = ctx.text(node.value);
    return {
      prop, value, via: 'assignment',
      s: t.type === 'Attr' ? t.nameTok.s : t.s, e: t.e,
      edit: { s: node.s, e: node.e, text: `${recv ? `${ctx.text(recv)}.` : ''}set_deferred("${prop}", ${value})` },
    };
  }
  if (node.type === 'Call') {
    const c = calleeOf(node);
    const prop = SETTERS[c.name];
    if (!prop || node.args.length !== 1) return null;
    if (prop === 'disabled' && !(c.recv && looksLikeCollisionShape(ctx, c.recv))) return null;
    const value = ctx.text(node.args[0]);
    return {
      prop, value, via: c.name,
      s: c.nameTok.s, e: c.nameTok.e,
      edit: { s: node.s, e: node.e, text: `${c.recv ? `${ctx.text(c.recv)}.` : ''}set_deferred("${prop}", ${value})` },
    };
  }
  return null;
}

defineRule({
  id: 'R001',
  family: 'R',
  title: 'Physics state changed inside a physics callback',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'Setting `monitoring`, `monitorable` or a CollisionShape\'s `disabled` inside body_entered, area_entered or an _on_*_entered handler.',
  why: 'These handlers run while the physics server is flushing queries. Godot refuses the change (\'Function blocked during in/out signal. Use set_deferred("monitoring", true/false).\') and the property keeps its old value. set_deferred() applies it after the flush.',
  check(ctx, rule) {
    const { names, lambdas } = connectedHandlers(ctx);
    const handlers = [
      ...ctx.nodes('FuncDecl').filter((f) => HANDLER_NAME.test(f.name) || names.has(f.name)).map((f) => ({ label: f.name, body: f.body })),
      ...[...lambdas].map((l) => ({ label: 'a connected lambda', body: l.body })),
    ];
    for (const { label, body } of handlers) {
      for (const stmt of body) {
        walk(stmt, (node) => {
          if (node.type === 'FuncDecl' || node.type === 'Lambda') return false; // runs later, not inside the flush
          const change = physicsChange(ctx, node);
          if (!change) return undefined;
          ctx.report(rule, {
            s: change.s, e: change.e,
            message: `${tick(change.prop)} is changed inside ${tick(label)}, which runs while physics is flushing queries. Godot rejects the change.`,
            fix: { tier: 'review', note: `Use set_deferred("${change.prop}", ${change.value}).`, edits: [change.edit] },
            facts: { property: change.prop, handler: label, via: change.via },
          });
          return undefined;
        });
      }
    }
  },
});
