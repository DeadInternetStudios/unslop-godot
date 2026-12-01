// D001, D002: frame time. A value that changes every frame must be scaled by
// delta exactly once, except where the engine already applies the step.
//
// Correct code that must stay quiet (spec section 16.4):
//   move_and_collide(velocity * delta)                     takes a motion
//   velocity += gravity * delta                            an acceleration
//   velocity.x = move_toward(velocity.x, t, ACCEL * delta) a step size
//   lerp(a, b, speed * delta)                              an accepted approximation

import { defineRule } from './registry.mjs';
import { calleeOf, isNumberLiteral, isVectorLiteral, mentionsName, PROCESS_FUNCS, some } from './util.mjs';

const tick = (s) => `\`${s}\``;

/** The name this frame callback gives its time step, or null when it takes none. */
function deltaName(fn) {
  const p = fn.params[0];
  return p ? p.name : null;
}

function mentionsDelta(expr, fn) {
  const name = deltaName(fn);
  return some(expr, (n) => (n.type === 'Name' && (n.name === 'delta' || n.name === name || /delta/i.test(n.name)))
    || (n.type === 'Call' && calleeOf(n).name && /delta_time|delta/i.test(calleeOf(n).name)));
}

/** A condition that fires once per press or release, not once per frame. */
function isOneShot(cond) {
  return some(cond, (n) => (n.type === 'Name' || n.type === 'Attr') && /just_(pressed|released)|is_action_just/.test(n.name ?? '') || (n.type === 'Call' && /just_(pressed|released)/.test(calleeOf(n).name ?? '')));
}

function isSelfRef(e) {
  return e.type === 'Self';
}

/** `velocity`, `velocity.x`, `self.velocity.y` -> the property chain, or null. */
function chain(e) {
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
function isScratch(e) {
  let cur = e;
  while (cur && cur.type === 'Attr') cur = cur.obj;
  return cur?.type === 'Name' && ['local', 'param', 'for', 'match'].includes(cur._ref?.kind);
}

const AXES = new Set(['x', 'y', 'z', 'w']);

function matchesProperty(target, names, { axis = true, subfields = [] } = {}) {
  const c = chain(target);
  if (!c || !c.length) return null;
  const [head, ...rest] = c;
  if (!names.includes(head)) return null;
  if (rest.length === 0) return head;
  if (rest.length === 1 && ((axis && AXES.has(rest[0])) || subfields.includes(rest[0]))) return `${head}.${rest[0]}`;
  return null;
}

function flattenProduct(e, out = []) {
  if (e.type === 'Binary' && (e.op === '*' || e.op === '/')) { flattenProduct(e.left, out); flattenProduct(e.right, out); return out; }
  out.push(e);
  return out;
}

function terms(e, out = []) {
  if (e.type === 'Binary' && (e.op === '+' || e.op === '-')) { terms(e.left, out); terms(e.right, out); return out; }
  out.push(e);
  return out;
}

// ---------------------------------------------------------------------------

defineRule({
  id: 'D002',
  family: 'D',
  title: 'delta applied to velocity before move_and_slide()',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  summary: '`velocity = direction * SPEED * delta` followed by move_and_slide(): the speed is scaled by delta twice.',
  why: 'move_and_slide() already multiplies velocity by the physics step. A velocity set to `speed * delta` is about 60 times too slow at 60 ticks per second, and changes if physics_ticks_per_second changes.',
  check(ctx, rule) {
    for (const fn of ctx.nodes('FuncDecl')) {
      if (!PROCESS_FUNCS.has(fn.name)) continue;
      const callsSlide = fn.body.some((s) => some(s, (n) => n.type === 'Call' && !n._lambda && calleeOf(n).name === 'move_and_slide' && (calleeOf(n).recv === null || isSelfRef(calleeOf(n).recv))));
      if (!callsSlide) continue;
      const visit = (node) => {
        if (node.type === 'Lambda' || node.type === 'FuncDecl') return;
        if (node.type === 'Assign' && node.op === '=' && matchesProperty(node.target, ['velocity']) && !isScratch(node.target)) {
          const target = chain(node.target).join('.');
          const rhs = node.value;
          const list = terms(rhs);
          const accumulates = list.some((t) => {
            const c = chain(t);
            return c && c.join('.') === target;
          });
          if (!accumulates && rhs.type !== 'Call') {
            for (const term of list) {
              const factors = flattenProduct(term);
              const isDelta = (f) => f.type === 'Name' && (f.name === 'delta' || f.name === deltaName(fn));
              if (!factors.some(isDelta)) continue;
              const operandsOnly = term.type === 'Binary' && term.op === '*' && isDelta(term.right);
              const edits = operandsOnly ? [{ s: term.left.e, e: term.right.e, text: '' }] : undefined;
              const deltaNode = factors.find(isDelta);
              ctx.report(rule, {
                s: deltaNode.s, e: deltaNode.e,
                message: `${tick(target)} is scaled by delta, but move_and_slide() already applies the physics step. The speed ends up depending on the tick rate.`,
                fix: { tier: 'review', note: 'Remove `* delta` from the velocity assignment. Keep delta on accelerations that add to velocity (gravity, friction).', edits },
                facts: { velocity: target, function: fn.name },
              });
              break;
            }
          }
        }
        for (const key of ['body', 'branches', 'cases']) {
          const v = node[key];
          if (Array.isArray(v)) for (const c of v) visit(c);
        }
      };
      for (const s of fn.body) visit(s);
    }
  },
});

// ---------------------------------------------------------------------------

const MOTION_PROPS = ['position', 'global_position', 'rotation', 'rotation_degrees', 'global_rotation', 'global_rotation_degrees', 'scale', 'offset', 'scroll_offset', 'velocity'];
const FADE_PROPS = ['modulate', 'self_modulate'];
const MOVE_CALLS = new Set(['rotate', 'rotate_x', 'rotate_y', 'rotate_z', 'translate', 'global_translate', 'move_local_x', 'move_local_y', 'move_local_z', 'rotate_object_local']);

function fmt(n) {
  const v = Math.round(n * 1e6) / 1e6;
  return Number.isInteger(v) ? String(v) : String(v);
}

function numberValue(e) {
  if (e.type === 'Literal') return Number(e.raw.replace(/_/g, ''));
  if (e.type === 'Unary' && e.op === '-') return -numberValue(e.arg);
  if (e.type === 'Unary' && e.op === '+') return numberValue(e.arg);
  return NaN;
}

/** A step that is the same every frame: a number, a vector of numbers, or a script constant holding one. */
function constantStep(ctx, e) {
  if (isNumberLiteral(e)) return { kind: 'number', value: numberValue(e) };
  if (isVectorLiteral(e)) return { kind: 'vector' };
  if (e.type === 'Name' && e._ref?.kind === 'member' && e._ref.hit.kind === 'const' && e._ref.hit.source === 'script') {
    const init = e._ref.hit.node.init;
    if (init && (isNumberLiteral(init) || isVectorLiteral(init))) return { kind: 'const' };
  }
  return null;
}

defineRule({
  id: 'D001',
  family: 'D',
  title: 'Per-frame change without delta',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  summary: '`position.x += 2`, `rotation += 0.1`, `rotate(0.05)`, `modulate.a -= 0.01` in _process or _physics_process: the motion depends on the frame rate.',
  why: 'A constant added every frame moves twice as far at 120 FPS as at 60 FPS. Multiply by delta, and scale the constant by 60 to keep the current speed at 60 FPS.',
  check(ctx, rule) {
    for (const fn of ctx.nodes('FuncDecl')) {
      if (!PROCESS_FUNCS.has(fn.name)) continue;
      const dname = deltaName(fn) ?? 'delta';
      const visit = (node, oneShot = false) => {
        if (node.type === 'Lambda' || node.type === 'FuncDecl') return;
        if (oneShot) return;
        if (node.type === 'If') {
          for (const br of node.branches) {
            const shot = br.cond ? isOneShot(br.cond) : false;
            for (const ch of br.body) visit(ch, shot);
          }
          return;
        }
        if (node.type === 'Assign' && (node.op === '+=' || node.op === '-=')) {
          const prop = matchesProperty(node.target, MOTION_PROPS) ?? (() => {
            const c = chain(node.target);
            return c && FADE_PROPS.includes(c[0]) && c[1] === 'a' && c.length === 2 ? `${c[0]}.a` : null;
          })();
          if (prop && !isScratch(node.target) && !mentionsDelta(node.value, fn) && !mentionsName(node.value, 'velocity')) {
            const step = constantStep(ctx, node.value);
            if (step) report(ctx, rule, fn, node, node.value, prop, step, dname);
          }
        } else if (node.type === 'Assign' && node.op === '=') {
          const prop = matchesProperty(node.target, MOTION_PROPS);
          const v = node.value;
          if (prop && !isScratch(node.target) && prop !== 'velocity' && v.type === 'Binary' && (v.op === '+' || v.op === '-')) {
            const left = chain(v.left);
            const mine = chain(node.target);
            if (left && mine && left.join('.') === mine.join('.') && !mentionsDelta(v.right, fn)) {
              const step = constantStep(ctx, v.right);
              if (step) report(ctx, rule, fn, node, v.right, prop, step, dname);
            }
          }
        } else if (node.type === 'ExprStmt' && node.expr.type === 'Call') {
          const call = node.expr;
          const c = calleeOf(call);
          if (c.name && MOVE_CALLS.has(c.name) && (c.recv === null || isSelfRef(c.recv)) && !mentionsDelta(call, fn)) {
            const arg = c.name === 'rotate_object_local' ? call.args[1] : call.args[0];
            const step = arg && constantStep(ctx, arg);
            if (step && (c.name !== 'rotate_object_local' || call.args.length === 2)) report(ctx, rule, fn, call, arg, `${c.name}()`, step, dname, true);
          }
        }
        for (const key of ['body', 'branches', 'cases']) {
          const v = node[key];
          if (Array.isArray(v)) for (const ch of v) visit(ch);
        }
      };
      for (const s of fn.body) visit(s);
    }
  },
});

function report(ctx, rule, fn, stmt, stepNode, what, step, dname, isCall = false) {
  const other = fn.params.length === 0;
  let edits;
  let note = `Multiply the step by ${dname} and scale the constant by 60 so the speed at 60 FPS stays the same.`;
  if (step.kind === 'number' && !other) {
    edits = [{ s: stepNode.s, e: stepNode.e, text: `${fmt(step.value * 60)} * ${dname}` }];
    note = `Use \`${fmt(step.value * 60)} * ${dname}\`: the same speed at 60 FPS, and the same speed at any other frame rate.`;
  } else if (step.kind === 'vector' && !other) {
    const args = stepNode.args.map((a) => fmt(numberValue(a) * 60));
    edits = [{ s: stepNode.s, e: stepNode.e, text: `${stepNode.callee.name}(${args.join(', ')}) * ${dname}` }];
    note = `Scale the vector by 60 and multiply it by ${dname}: same speed at 60 FPS, frame-rate independent.`;
  }
  if (other) note += ` ${fn.name}() takes no delta yet: add the parameter (see T012).`;
  ctx.report(rule, {
    s: stmt.s, e: stmt.e,
    message: `${tick(what)} changes by a fixed amount every frame, so it runs faster at higher frame rates.`,
    fix: { tier: 'review', note, edits },
    facts: { property: what, function: fn.name, call: isCall },
  });
}
