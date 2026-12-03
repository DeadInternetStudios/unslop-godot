// D001, D002: frame time. A value that changes every frame must be scaled by
// delta exactly once, except where the engine already applies the step.
//
// Correct code that must stay quiet (spec section 16.4):
//   move_and_collide(velocity * delta)                     takes a motion
//   velocity += gravity * delta                            an acceleration
//   velocity.x = move_toward(velocity.x, t, ACCEL * delta) a step size
//   lerp(a, b, speed * delta)                              an accepted approximation

import { defineRule } from './registry.mjs';
import { calleeOf, mentionsName, ownLines, PROCESS_FUNCS, some } from './util.mjs';
import { chain, comparesProperty, constantStep, deltaName, flattenProduct, fmt, isOneShot, isScratch, isSelfRef, matchesProperty, mentionsDelta, numberValue, terms, tick } from './frame-util.mjs';

// ---------------------------------------------------------------------------

defineRule({
  id: 'D002',
  family: 'D',
  title: 'delta applied to velocity before move_and_slide()',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  summary: '`velocity = direction * SPEED * delta`, `velocity *= delta` or `velocity = Vector2(x * delta, y)` followed by move_and_slide(): the speed is scaled by delta twice.',
  why: 'move_and_slide() already multiplies velocity by the physics step. A velocity set to `speed * delta` is about 60 times too slow at 60 ticks per second, and changes if physics_ticks_per_second changes. `velocity *= delta` does the same to a velocity that was set a line before. On one that was not, it shrinks the velocity to nothing within a few ticks.',
  check(ctx, rule) {
    for (const fn of ctx.nodes('FuncDecl')) {
      if (!PROCESS_FUNCS.has(fn.name)) continue;
      const callsSlide = fn.body.some((s) => some(s, (n) => n.type === 'Call' && !n._lambda && calleeOf(n).name === 'move_and_slide' && (calleeOf(n).recv === null || isSelfRef(calleeOf(n).recv))));
      if (!callsSlide) continue;
      const isDelta = (f) => f.type === 'Name' && (f.name === 'delta' || f.name === deltaName(fn));
      const report = (target, deltaNode, fix) => ctx.report(rule, {
        s: deltaNode.s, e: deltaNode.e,
        message: `${tick(target)} is scaled by delta, but move_and_slide() already applies the physics step. The speed ends up depending on the tick rate.`,
        fix: { tier: 'review', ...fix },
        facts: { velocity: target, function: fn.name },
      });
      const removeDelta = 'Remove `* delta` from the velocity assignment. Keep delta on accelerations that add to velocity (gravity, friction).';
      const removeLine = 'Remove the line that multiplies the velocity by delta. Keep delta on accelerations that add to velocity (gravity, friction).';
      // A statement that only scales the velocity by delta has no job once the delta is gone: its line goes (`pass` if it was all its block had).
      const withoutStatement = (node, siblings) => {
        if (siblings === 1) return [{ s: node.s, e: node.e, text: 'pass' }];
        const lines = ownLines(ctx, node.s, node.e);
        return lines ? [{ s: lines.s, e: lines.e, text: '' }] : undefined;
      };
      // The first term of these expressions that has delta as a factor: `speed * delta`, or `direction * speed * delta`.
      const firstScaled = (parts) => {
        for (const part of parts) {
          for (const term of terms(part)) {
            const delta = flattenProduct(term).find(isDelta);
            if (delta) return { term, delta };
          }
        }
        return null;
      };
      const mentionsVelocity = (e) => some(e, (n) => (n.type === 'Name' || n.type === 'Attr') && n.name === 'velocity');
      const visit = (node, siblings = 2) => {
        if (node.type === 'Lambda' || node.type === 'FuncDecl') return;
        if (node.type === 'Assign' && matchesProperty(node.target, ['velocity']) && !isScratch(node.target)) {
          const target = chain(node.target).join('.');
          if (node.op === '*=') {
            // `velocity *= delta`. A sum or a call around delta (`velocity *= 1.0 - friction * delta`) is a damping factor and stays quiet.
            const deltaNode = flattenProduct(node.value).find(isDelta);
            if (deltaNode) report(target, deltaNode, { note: removeLine, edits: isDelta(node.value) ? withoutStatement(node, siblings) : undefined });
          } else if (node.op === '=') {
            const rhs = node.value;
            const accumulates = terms(rhs).some((t) => {
              const c = chain(t);
              return c && c.join('.') === target;
            });
            // `Vector2(x * delta, y)` sets velocity from its parts. A part that reads the velocity (`velocity.y + gravity * delta`) is an acceleration; any other call is a step size.
            const parts = rhs.type !== 'Call' ? [rhs] : ['Vector2', 'Vector3'].includes(calleeOf(rhs).name) && calleeOf(rhs).recv === null ? rhs.args.filter((a) => !mentionsVelocity(a)) : [];
            const hit = accumulates ? null : firstScaled(parts);
            if (hit) {
              const product = hit.term.type === 'Binary' && hit.term.op === '*';
              const operandsOnly = product && isDelta(hit.term.right);
              // `velocity = velocity * delta` (or `delta * velocity`): without the delta it would say `velocity = velocity`.
              const other = product ? (isDelta(hit.term.right) ? hit.term.left : isDelta(hit.term.left) ? hit.term.right : null) : null;
              const scalesItself = hit.term === rhs && !!other && chain(other)?.join('.') === target;
              if (scalesItself) report(target, hit.delta, { note: removeLine, edits: withoutStatement(node, siblings) });
              else report(target, hit.delta, { note: removeDelta, edits: operandsOnly ? [{ s: hit.term.left.e, e: hit.term.right.e, text: '' }] : undefined });
            }
          }
        }
        for (const key of ['body', 'branches', 'cases']) {
          const v = node[key];
          if (Array.isArray(v)) for (const c of v) visit(c, key === 'body' ? v.length : 2);
        }
      };
      for (const s of fn.body) visit(s, fn.body.length);
    }
  },
});

// ---------------------------------------------------------------------------

const MOTION_PROPS = ['position', 'global_position', 'rotation', 'rotation_degrees', 'global_rotation', 'global_rotation_degrees', 'scale', 'offset', 'scroll_offset', 'velocity'];
const FADE_PROPS = ['modulate', 'self_modulate'];
const MOVE_CALLS = new Set(['rotate', 'rotate_x', 'rotate_y', 'rotate_z', 'translate', 'global_translate', 'move_local_x', 'move_local_y', 'move_local_z', 'rotate_object_local']);

defineRule({
  id: 'D001',
  family: 'D',
  title: 'Per-frame change without delta',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  summary: '`position.x += 2`, `rotation += 0.1`, `rotate(0.05)`, `modulate.a -= 0.01` in _process: the motion follows the frame rate. In _physics_process it follows the tick rate, which is fixed at 60 unless the project changes it, so it is only an advisory there.',
  why: 'A constant added every frame moves twice as far at 120 FPS as at 60 FPS. Multiply by delta, and scale the constant by 60 to keep the current speed at 60 FPS. In _physics_process the step happens a fixed number of times per second, so the speed is steady, but it is tied to physics_ticks_per_second and cannot be tuned in units per second.',
  check(ctx, rule) {
    for (const fn of ctx.nodes('FuncDecl')) {
      if (!PROCESS_FUNCS.has(fn.name)) continue;
      const dname = deltaName(fn) ?? 'delta';
      const visit = (node, oneShot = false, guards = []) => {
        if (node.type === 'Lambda' || node.type === 'FuncDecl') return;
        if (oneShot) return;
        if (node.type === 'If') {
          for (const br of node.branches) {
            const shot = br.cond ? isOneShot(br.cond) : false;
            for (const ch of br.body) visit(ch, shot, br.cond ? [...guards, br.cond] : guards);
          }
          return;
        }
        if (node.type === 'Assign' && (node.op === '+=' || node.op === '-=')) {
          const prop = matchesProperty(node.target, MOTION_PROPS) ?? (() => {
            const c = chain(node.target);
            return c && FADE_PROPS.includes(c[0]) && c[1] === 'a' && c.length === 2 ? `${c[0]}.a` : null;
          })();
          if (prop && !isScratch(node.target) && !mentionsDelta(node.value, fn) && !mentionsName(node.value, 'velocity') && !guards.some((g) => comparesProperty(g, node.target))) {
            const step = constantStep(ctx, node.value);
            if (step) report(ctx, rule, fn, node, node.value, prop, step, dname);
          }
        } else if (node.type === 'Assign' && node.op === '=') {
          const prop = matchesProperty(node.target, MOTION_PROPS);
          const v = node.value;
          if (prop && !isScratch(node.target) && prop !== 'velocity' && v.type === 'Binary' && (v.op === '+' || v.op === '-')) {
            const left = chain(v.left);
            const mine = chain(node.target);
            if (left && mine && left.join('.') === mine.join('.') && !mentionsDelta(v.right, fn) && !guards.some((g) => comparesProperty(g, node.target))) {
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
          if (Array.isArray(v)) for (const ch of v) visit(ch, false, guards);
        }
      };
      for (const s of fn.body) visit(s);
    }
  },
});

function report(ctx, rule, fn, stmt, stepNode, what, step, dname, isCall = false) {
  const other = fn.params.length === 0;
  const physics = fn.name === '_physics_process';
  let edits;
  let note = `Multiply the step by ${dname} and scale the constant by 60 so the speed at 60 FPS stays the same.`;
  if (step.kind === 'number' && !other) {
    edits = [{ s: stepNode.s, e: stepNode.e, text: `${fmt(step.value * 60)} * ${dname}` }];
    note = `Use \`${fmt(step.value * 60)} * ${dname}\`: the same speed at 60 ${physics ? 'ticks' : 'FPS'}, and the same speed at any other ${physics ? 'tick' : 'frame'} rate.`;
  } else if (step.kind === 'vector' && !other) {
    const args = stepNode.args.map((a) => fmt(numberValue(a) * 60));
    edits = [{ s: stepNode.s, e: stepNode.e, text: `${stepNode.callee.name}(${args.join(', ')}) * ${dname}` }];
    note = `Scale the vector by 60 and multiply it by ${dname}: same speed at 60 ${physics ? 'ticks' : 'FPS'}, and ${physics ? 'tick' : 'frame'}-rate independent.`;
  }
  if (other) note += ` ${fn.name}() takes no delta yet: add the parameter (see T012).`;
  ctx.report(rule, {
    s: stmt.s, e: stmt.e,
    severity: physics ? 'advisory' : undefined,
    message: physics
      ? `${tick(what)} changes by a fixed amount every physics tick, so the speed is tied to the tick rate (60 per second unless the project sets another).`
      : `${tick(what)} changes by a fixed amount every frame, so it runs faster at higher frame rates.`,
    fix: { tier: 'review', note, edits },
    facts: { property: what, function: fn.name, call: isCall },
  });
}
