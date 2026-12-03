// D003 to D006: more ways code depends on the frame, or on the wrong callback.
//
//   D003  smoothing with a fixed weight every frame:  x = lerp(x, target, 0.1)
//   D004  a physics body moved by `position`, or moved outside the physics callback
//   D005  frames counted as if they were seconds:     frames += 1; if frames >= 60
//   D006  gravity of 9.8 in a world measured in pixels
//
// Correct code that must stay quiet (spec section 16.4):
//   lerp(a, b, speed * delta)               an accepted approximation
//   lerp(a, b, 0.5) outside a frame callback, or in answer to a key press
//   move_toward(velocity.x, 0, SPEED)       the step Godot's own template uses
//   velocity.y -= 9.8 * delta               gravity in meters in a 3D scene

import { defineRule } from './registry.mjs';
import { walk } from '../gdscript/parser.mjs';
import { calleeOf, classDocsUrl, docsUrl, PROCESS_FUNCS, some } from './util.mjs';
import { chain, constantStep, deltaName, flattenProduct, fmt, isOneShot, isScratch, matchesProperty, mentionsDelta, numberValue, tick } from './frame-util.mjs';

/** Every statement that runs once per frame in `_process` or `_physics_process`, and not on a key press. */
function eachFrameStatement(ctx, visit) {
  for (const fn of ctx.nodes('FuncDecl')) {
    if (!PROCESS_FUNCS.has(fn.name)) continue;
    const go = (node) => {
      if (node.type === 'Lambda' || node.type === 'FuncDecl') return;
      if (node.type === 'If') {
        for (const branch of node.branches) {
          if (branch.cond && isOneShot(branch.cond)) continue;
          for (const child of branch.body) go(child);
        }
        return;
      }
      visit(node, fn);
      for (const key of ['body', 'branches', 'cases']) {
        const v = node[key];
        if (Array.isArray(v)) for (const child of v) go(child);
      }
    };
    for (const stmt of fn.body) go(stmt);
  }
}

const squash = (s) => s.replace(/\s+/g, '');
const sameText = (ctx, a, b) => squash(ctx.text(a)) === squash(ctx.text(b));

/** The class this script extends, if the engine knows it: `CharacterBody2D`, `RigidBody3D`, ... */
function nativeBase(ctx) {
  return ctx.resolver.chain(ctx.model).native ?? null;
}

const isKind = (ctx, ...names) => {
  const base = nativeBase(ctx);
  return !!base && names.some((n) => base === n || ctx.facts.isSubclassOf(base, n));
};

// ---------------------------------------------------------------------------
// D003

/** The fixed weight of a smoothing call: a number in (0, 1), or a script constant holding one. */
function fixedWeight(ctx, e) {
  const step = constantStep(ctx, e);
  if (!step || step.kind === 'vector') return null;
  const value = step.kind === 'number' ? step.value : numberValue(e._ref.hit.node.init);
  return Number.isFinite(value) && value > 0 && value < 1 ? value : null;
}

/** The rate that gives the same feel as `weight` per frame at 60 frames per second. */
const rateFor = (weight) => Math.round(-Math.log(1 - weight) * 60 * 100) / 100;

const SMOOTH_METHODS = new Set(['lerp', 'slerp', 'interpolate_with']);
const SMOOTH_FUNCS = new Set(['lerp', 'lerpf', 'lerp_angle']);

/** `{ weightNode, what }` when this statement pulls a persistent value a fixed fraction toward a goal. */
function smoothing(ctx, node) {
  if (node.type !== 'Assign' || isScratch(node.target)) return null;
  const target = node.target;
  if (node.op === '=' && node.value.type === 'Call') {
    const call = node.value;
    const c = calleeOf(call);
    if (c.recv === null && SMOOTH_FUNCS.has(c.name) && call.args.length === 3 && call._call?.kind === 'global' && sameText(ctx, call.args[0], target)) {
      return { weightNode: call.args[2], what: `${c.name}()`, target };
    }
    if (c.recv && SMOOTH_METHODS.has(c.name) && call.args.length === 2 && sameText(ctx, c.recv, target)) {
      return { weightNode: call.args[1], what: `${c.name}()`, target };
    }
    return null;
  }
  // `x += (goal - x) * 0.1` and `x = x + (goal - x) * 0.1` are the same smoothing, written out
  const product = node.op === '+=' ? node.value : node.op === '=' && node.value.type === 'Binary' && node.value.op === '+' && sameText(ctx, node.value.left, target) ? node.value.right : null;
  if (!product) return null;
  const factors = flattenProduct(product);
  const gap = factors.find((f) => f.type === 'Binary' && f.op === '-' && sameText(ctx, f.right, target));
  const weights = factors.filter((f) => f !== gap);
  if (!gap || weights.length !== 1) return null;
  return { weightNode: weights[0], what: 'a fixed fraction of the remaining distance', target, inProduct: true };
}

defineRule({
  id: 'D003',
  family: 'D',
  title: 'Smoothing with a fixed weight every frame',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  summary: '`position = lerp(position, target, 0.1)` in _process: the smoothing is a fraction per frame, so it is faster at 144 FPS than at 60. (In _physics_process the tick rate is fixed, so a fixed weight there is fine.)',
  why: 'A weight of 0.1 covers a tenth of the remaining distance every frame, and the number of frames per second varies. The distance covered per second follows the frame rate, so the movement feels different on every machine. `1.0 - exp(-k * delta)` is the same smoothing measured in time.',
  check(ctx, rule) {
    eachFrameStatement(ctx, (node, fn) => {
      if (fn.name !== '_process') return; // physics ticks come at a fixed rate: a fixed weight there is steady
      const found = smoothing(ctx, node);
      if (!found) return;
      if (mentionsDelta(found.weightNode, fn)) return;
      const weight = fixedWeight(ctx, found.weightNode);
      if (weight === null) return;
      const dname = deltaName(fn);
      const k = rateFor(weight);
      const curve = `1.0 - exp(-${fmt(k)} * ${dname ?? 'delta'})`;
      const replacement = found.inProduct ? `(${curve})` : curve;
      ctx.report(rule, {
        s: found.weightNode.s, e: found.weightNode.e,
        message: `${tick(ctx.text(found.weightNode))} is a fixed weight applied once per frame, so it runs faster at higher frame rates.`,
        fix: {
          tier: 'review',
          note: dname
            ? `Use \`${curve}\` as the weight: the same speed at 60 FPS, and the same speed at every other frame rate. (\`k\` is -60 * ln(1 - ${fmt(weight)}).)`
            : `${fn.name}() takes no delta yet (see T012); then use \`${curve}\` as the weight.`,
          edits: dname ? [{ s: found.weightNode.s, e: found.weightNode.e, text: replacement }] : undefined,
        },
        facts: { weight, rate: k, what: found.what, function: fn.name },
        docs: [docsUrl(ctx.target, 'tutorials/scripting/gdscript/gdscript_basics.html')],
      });
    });
  },
});

// ---------------------------------------------------------------------------
// D004

const CLAMPS = new Set(['clamp', 'clampf', 'clampi', 'wrap', 'wrapf', 'wrapi', 'posmod', 'fposmod', 'min', 'max', 'minf', 'maxf']);

/**
 * A pose written as a step (`position += v * delta`, `position = position + v`) or computed from velocity
 * or delta: that is walking. A plain `position = spawn_point` is a teleport and is fine.
 */
function movesEveryFrame(ctx, node, fn) {
  if (node.op !== '=') return true;
  const target = squash(ctx.text(node.target));
  return mentionsDelta(node.value, fn) || some(node.value, (n) => (n.type === 'Name' && n.name === 'velocity') || (n.type === 'Name' || n.type === 'Attr') && squash(ctx.text(n)) === target);
}

/** `position.x = clamp(position.x, 0, 640)`: keeping a body on screen is not walking it. */
function keepsInBounds(value) {
  return value.type === 'Call' && CLAMPS.has(calleeOf(value).name);
}

/** The Godot 3 bodies a script can still extend, and the classes Godot 4 renamed them to. */
const GODOT3_BODIES = { KinematicBody2D: 'CharacterBody2D', KinematicBody: 'CharacterBody3D', RigidBody: 'RigidBody3D' };

const TRANSLATION = ['position', 'global_position', 'transform', 'global_transform'];
const POSE = [...TRANSLATION, 'rotation', 'global_rotation', 'rotation_degrees', 'global_rotation_degrees'];
const MOVE_BODY = new Set(['move_and_slide', 'move_and_collide']);

defineRule({
  id: 'D004',
  family: 'D',
  title: 'Physics body moved the wrong way',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  summary: '`move_and_slide()` in _process, `position += …` on a CharacterBody, or a RigidBody\'s position set by hand: the physics engine is bypassed or fights the script.',
  why: 'Physics bodies are meant to move in `_physics_process`: the engine steps them at a fixed rate and `move_and_slide()` uses that step. Writing `position` on a CharacterBody skips collision entirely, so it walks through walls; a RigidBody\'s position is owned by the solver and is overwritten on the next step.',
  // `position.x += 2` on a body is one mistake with one repair (move it through velocity); D001's "scale it by delta" would keep the wrong write.
  supersedes: ['D001'],
  check(ctx, rule) {
    // A Godot 3 base is not a class yet (V001 renames it), but the mistake is the same, and it must not wait for the rename to be found.
    const renamed3 = GODOT3_BODIES[ctx.model.extendsDecl?.value] ?? null;
    const character = isKind(ctx, 'CharacterBody2D', 'CharacterBody3D') || /^CharacterBody/.test(renamed3 ?? '');
    const rigid = isKind(ctx, 'RigidBody2D', 'RigidBody3D') || /^RigidBody/.test(renamed3 ?? '');
    if (!character && !rigid) return;
    const base = nativeBase(ctx) ?? renamed3;
    const renamed = new Set();
    // a rigid body that the script freezes is moved by the script on purpose (dragging, platforms)
    const frozenByScript = ctx.ast.tokens.some((t) => t.t === 'ident' && (t.v === 'freeze' || t.v === 'freeze_mode'));
    eachFrameStatement(ctx, (node, fn) => {
      // move_and_slide() called where there is no physics step
      if (character && fn.name === '_process') {
        const calls = node.type === 'ExprStmt' ? [node.expr] : node.type === 'Assign' || node.type === 'VarDecl' ? [node.value ?? node.init] : [];
        for (const call of calls) {
          if (call?.type !== 'Call') continue;
          const c = calleeOf(call);
          if (!MOVE_BODY.has(c.name) || !(c.recv === null || c.recv.type === 'Self')) continue;
          const canRename = !renamed.has(fn) && !ctx.model.funcs.has('_physics_process');
          renamed.add(fn);
          ctx.report(rule, {
            s: c.nameTok.s, e: call.e,
            message: `\`${c.name}()\` is called in \`_process\`, which runs once per rendered frame. The docs say to call it from \`_physics_process\`: it moves the body with the physics step.`,
            fix: {
              tier: 'review',
              note: 'Move the movement code into `_physics_process(delta)`. Keep drawing and animation code in `_process`.',
              edits: canRename ? [{ s: fn.nameTok.s, e: fn.nameTok.e, text: '_physics_process' }] : undefined,
            },
            facts: { call: c.name, function: fn.name, base },
            docs: [classDocsUrl(ctx.target, base, 'class-characterbody2d-method-move-and-slide')],
          });
        }
      }
      // the pose written by hand
      if (node.type !== 'Assign') return;
      const prop = matchesProperty(node.target, character ? TRANSLATION : POSE, { axis: true, subfields: ['origin'] });
      if (!prop || isScratch(node.target) || keepsInBounds(node.value)) return;
      // a whole transform is a rotation or a teleport; the origin is the walking
      if ((prop === 'transform' || prop === 'global_transform') && character) return;
      if (!movesEveryFrame(ctx, node, fn)) return;
      if (rigid && frozenByScript) return;
      if (character) {
        ctx.report(rule, {
          s: node.s, e: node.e,
          message: `\`${prop}\` is set directly on a ${tick(base)}, so the body ignores walls and floors.`,
          fix: { tier: 'review', note: 'Set `velocity` and call `move_and_slide()` in `_physics_process`, or use `move_and_collide(motion)`. Writing `position` is for teleporting (a respawn), not for walking.' },
          facts: { property: prop, function: fn.name, base },
        });
      } else {
        ctx.report(rule, {
          s: node.s, e: node.e,
          message: `\`${prop}\` of a ${tick(base)} is set every frame, but the physics engine owns the position of a rigid body and overwrites it.`,
          fix: { tier: 'review', note: 'Push the body with `apply_force()` or `apply_central_impulse()`, set `linear_velocity`, or move it from `_integrate_forces(state)` (change `state.transform`) when it must be teleported.' },
          facts: { property: prop, function: fn.name, base },
        });
      }
    });
  },
});

// ---------------------------------------------------------------------------
// D005

/**
 * A frame counter that acts as a repeating timer: it is compared with a number of frames
 * worth half a second or more (`% 30`, `>= 60`) and, for a comparison that is not a modulo,
 * set back to zero. Counting 6 frames to spread work out, or waiting 40 frames once for a
 * screenshot, is frame counting on purpose.
 */
const LONG_ENOUGH = 30;

defineRule({
  id: 'D005',
  family: 'D',
  title: 'Frames counted as seconds',
  severity: 'warning',
  confidence: 'medium',
  tier: 'review',
  summary: '`frames += 1` in _process followed by `if frames >= 60: frames = 0`: a timer that is one second at 60 FPS and half a second at 120.',
  why: 'Frames per second is not a constant: it changes with the machine, with vsync and with load. A count of frames is a duration only on the machine where it was tuned. `delta` is the time since the last frame, so adding it up gives seconds on every machine.',
  check(ctx, rule) {
    for (const fn of ctx.nodes('FuncDecl')) {
      if (fn.name !== '_process') continue;
      const counters = new Map(); // counter name -> the increment statement
      const timers = new Set();
      const resets = new Set();
      const one = (e) => e?.type === 'Literal' && e.kind === 'int' && Number(e.raw) === 1;
      const count = (e) => (e?.type === 'Literal' && e.kind === 'int' ? Number(e.raw.replace(/_/g, '')) : NaN);
      const named = (e) => { const c = chain(e); return c && c.length === 1 ? c[0] : null; };
      // only an increment that runs on every call counts frames; one inside an `if` counts events
      for (const stmt of fn.body) {
        if (stmt.type !== 'Assign' || isScratch(stmt.target)) continue;
        const name = named(stmt.target);
        const incr = stmt.op === '+=' ? one(stmt.value) : stmt.op === '=' && stmt.value.type === 'Binary' && stmt.value.op === '+' && one(stmt.value.right) && named(stmt.value.left) === name;
        if (name && incr) counters.set(name, stmt);
      }
      const compared = new Map(); // name -> { modulo, plain }
      const visit = (node) => {
        if (node.type === 'Lambda' || node.type === 'FuncDecl') return false;
        if (node.type === 'Assign') {
          const name = named(node.target);
          if (name && ((node.op === '=' && count(node.value) === 0) || (node.op === '-=' && count(node.value) >= LONG_ENOUGH))) resets.add(name);
        } else if (node.type === 'Binary' && ['>=', '>', '==', '%'].includes(node.op)) {
          const left = named(node.left);
          const right = named(node.right);
          const note = (name, n) => {
            if (!(n >= LONG_ENOUGH)) return;
            const entry = compared.get(name) ?? { modulo: false, plain: false };
            if (node.op === '%') entry.modulo = true; else entry.plain = true;
            compared.set(name, entry);
          };
          if (left) note(left, count(node.right));
          if (right && node.op !== '%') note(right, count(node.left));
        }
        return undefined;
      };
      for (const stmt of fn.body) walk(stmt, visit);
      for (const [name, entry] of compared) if (entry.modulo || (entry.plain && resets.has(name))) timers.add(name);
      for (const [name, stmt] of counters) {
        if (!timers.has(name)) continue;
        ctx.report(rule, {
          s: stmt.s, e: stmt.e,
          message: `\`${name}\` counts frames and is compared with a number of frames, so the interval changes with the frame rate.`,
          fix: { tier: 'review', note: `Add the time instead: \`${name} += delta\`, and compare with seconds (\`${name} >= 1.0\`). A Timer node, or \`await get_tree().create_timer(1.0).timeout\`, does the same without a variable. Declare \`${name}\` as a float.` },
          facts: { counter: name, function: fn.name },
        });
      }
    }
  },
});

// ---------------------------------------------------------------------------
// D006

const METER_GRAVITY = new Set([9.8, 9.81, 9.807, 9.80665, 10]);

defineRule({
  id: 'D006',
  family: 'D',
  title: 'Gravity of 9.8 in a 2D pixel world',
  severity: 'warning',
  confidence: 'medium',
  tier: 'review',
  summary: '`velocity.y += 9.8 * delta` in a 2D script: 9.8 is meters per second squared, and a 2D game counts pixels.',
  why: 'Godot 2D works in pixels, and its default gravity is 980 pixels per second squared. Adding 9.8 gives the character a hundredth of that, so it floats. The same number is right in 3D, where one unit is a meter.',
  supersedes: ['D001'],
  check(ctx, rule) {
    if (!isKind(ctx, 'Node2D')) return;
    eachFrameStatement(ctx, (node, fn) => {
      if (node.type !== 'Assign' || (node.op !== '+=' && node.op !== '-=' && node.op !== '=')) return;
      if (matchesProperty(node.target, ['velocity'], { axis: true }) !== 'velocity.y' || isScratch(node.target)) return;
      const value = node.op === '=' ? (node.value.type === 'Binary' && node.value.op === '+' ? node.value.right : null) : node.value;
      if (!value) return;
      const factors = flattenProduct(value);
      const number = factors.map((f) => constantStep(ctx, f)).find((s) => s && s.kind !== 'vector');
      if (!number) return;
      const literal = factors.find((f) => constantStep(ctx, f));
      const amount = Math.abs(number.kind === 'number' ? number.value : numberValue(literal._ref.hit.node.init));
      if (!METER_GRAVITY.has(amount)) return;
      const timed = mentionsDelta(value, fn);
      ctx.report(rule, {
        s: node.s, e: node.e,
        message: `Gravity of ${fmt(amount)} in a 2D script: that is meters per second squared, and the 2D world is in pixels (the default is 980).${timed ? '' : ' It is also added once per frame, without delta.'}`,
        fix: {
          tier: 'review',
          note: 'Read the project gravity: `var gravity: float = ProjectSettings.get_setting("physics/2d/default_gravity")`, then `velocity.y += gravity * delta`.',
        },
        facts: { amount, function: fn.name, delta: timed },
        docs: [docsUrl(ctx.target, 'tutorials/physics/physics_introduction.html')],
      });
    });
  },
});
