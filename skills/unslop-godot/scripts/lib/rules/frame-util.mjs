// What the frame-time rules share: reading a frame callback, telling a step from a
// state, and the numbers that make a per-frame constant frame-rate independent.

import { calleeOf, isNumberLiteral, isVectorLiteral, some } from './util.mjs';

export const tick = (s) => `\`${s}\``;

/** The name this frame callback gives its time step, or null when it takes none. */
export function deltaName(fn) {
  const p = fn.params[0];
  return p ? p.name : null;
}

export function mentionsDelta(expr, fn) {
  const name = deltaName(fn);
  return some(expr, (n) => (n.type === 'Name' && (n.name === 'delta' || n.name === name || /delta/i.test(n.name)))
    || (n.type === 'Call' && calleeOf(n).name && /delta_time|delta/i.test(calleeOf(n).name)));
}

/** A condition that fires once per press or release, not once per frame. */
export function isOneShot(cond) {
  return some(cond, (n) => (n.type === 'Name' || n.type === 'Attr') && /just_(pressed|released)|is_action_just/.test(n.name ?? '') || (n.type === 'Call' && /just_(pressed|released)/.test(calleeOf(n).name ?? '')));
}

/**
 * Does `cond` test the property that `target` names against a limit? In `if position.x < -320:` the
 * statement `position.x += 320` puts the value back inside a range. It is a reset, and the frame
 * rate does not change how far anything moves.
 */
export function comparesProperty(cond, target) {
  const mine = chain(target)?.join('.');
  if (!mine) return false;
  return some(cond, (n) => n.type === 'Binary' && ['<', '>', '<=', '>='].includes(n.op) && [n.left, n.right].some((side) => chain(side)?.join('.') === mine));
}

export function isSelfRef(e) {
  return e.type === 'Self';
}

/** `velocity`, `velocity.x`, `self.velocity.y` -> the property chain, or null. */
export function chain(e) {
  const parts = [];
  let cur = e;
  while (cur) {
    if (cur.type === 'Attr') { parts.unshift(cur.name); cur = cur.obj; }
    else if (cur.type === 'Name') { parts.unshift(cur.name); return parts; }
    else if (isSelfRef(cur)) return parts;
    else return null;
  }
  return null;
}

/** A local, parameter or loop variable is scratch space; only members persist from frame to frame. */
export function isScratch(e) {
  let cur = e;
  while (cur && cur.type === 'Attr') cur = cur.obj;
  return cur?.type === 'Name' && ['local', 'param', 'for', 'match'].includes(cur._ref?.kind);
}

export const AXES = new Set(['x', 'y', 'z', 'w']);

export function matchesProperty(target, names, { axis = true, subfields = [] } = {}) {
  const c = chain(target);
  if (!c || !c.length) return null;
  const [head, ...rest] = c;
  if (!names.includes(head)) return null;
  if (rest.length === 0) return head;
  if (rest.length === 1 && ((axis && AXES.has(rest[0])) || subfields.includes(rest[0]))) return `${head}.${rest[0]}`;
  return null;
}

export function flattenProduct(e, out = []) {
  if (e.type === 'Binary' && (e.op === '*' || e.op === '/')) { flattenProduct(e.left, out); flattenProduct(e.right, out); return out; }
  out.push(e);
  return out;
}

export function terms(e, out = []) {
  if (e.type === 'Binary' && (e.op === '+' || e.op === '-')) { terms(e.left, out); terms(e.right, out); return out; }
  out.push(e);
  return out;
}

export function fmt(n) {
  const v = Math.round(n * 1e6) / 1e6;
  return Number.isInteger(v) ? String(v) : String(v);
}

export function numberValue(e) {
  if (e.type === 'Literal') return Number(e.raw.replace(/_/g, ''));
  if (e.type === 'Unary' && e.op === '-') return -numberValue(e.arg);
  if (e.type === 'Unary' && e.op === '+') return numberValue(e.arg);
  return NaN;
}

/** A step that is the same every frame: a number, a vector of numbers, or a script constant holding one. */
export function constantStep(ctx, e) {
  if (isNumberLiteral(e)) return { kind: 'number', value: numberValue(e) };
  if (isVectorLiteral(e)) return { kind: 'vector' };
  if (e.type === 'Name' && e._ref?.kind === 'member' && e._ref.hit.kind === 'const' && e._ref.hit.source === 'script') {
    const init = e._ref.hit.node.init;
    if (init && (isNumberLiteral(init) || isVectorLiteral(init))) return { kind: 'const' };
  }
  return null;
}
