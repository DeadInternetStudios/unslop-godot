// A002 and V005: a call with the wrong arguments.
//
// A002 compares every call it can resolve with the signature in the facts (or
// with the script's own `func`). Godot refuses these at parse time. V005 is
// the Godot 3 subset, where the answer is a rewrite and not "add an argument".
// V005 speaks for those calls; A002 and A001 stay quiet on the same range.

import { defineRule } from './registry.mjs';
import { calleeOf, classDocsUrl, docsUrl, joinList } from './util.mjs';

const tick = (s) => `\`${s}\``;

// ---------------------------------------------------------------------------
// Reading a call

/** The receiver's class is known well enough to trust its method list. */
function certainReceiver(recv) {
  if (!recv) return false;
  if (recv.k === 'class' || recv.k === 'script') return true;
  if (recv.k !== 'inst') return false;
  return !recv.weak || !!recv.exact || !!recv.fromPath;
}

/** `{ name, owner, min, max, params, native }` for a call that resolves, else null. */
function signatureOf(ctx, call) {
  const ref = call._call;
  if (!ref) return null;
  const callee = call.callee;
  let hit = null;
  if (callee.type === 'Name') {
    if (ref.kind !== 'global' && ref.kind !== 'member') return null;
    hit = ref.hit;
  } else if (callee.type === 'Attr' && ref.kind === 'attr') {
    if (!certainReceiver(ref.recv)) return null;
    hit = ref.hit;
  }
  if (!hit?.kind || hit.synthetic || hit.complete === false) return null;

  if (hit.source === 'script') {
    if (hit.kind !== 'func') return null;
    const params = hit.node.params;
    const rest = params.some((p) => p.rest);
    return {
      name: callee.name, native: false, owner: null,
      min: params.filter((p) => !p.default && !p.rest).length,
      max: rest ? Infinity : params.length,
      params: params.filter((p) => !p.rest).map((p) => ({ name: p.name, type: p.typeRef?.name, optional: !!p.default, default: p.default ? ctx.text(p.default) : undefined })),
    };
  }
  if (hit.kind !== 'method' || !Array.isArray(hit.params)) return null;
  return nativeSignature(callee.name, hit);
}

function nativeSignature(name, hit) {
  const vararg = String(hit.flags ?? '').includes('vararg');
  return {
    name, native: true, owner: hit.owner,
    min: hit.params.filter((p) => p.default === undefined || p.default === null || p.default === '').length,
    max: vararg ? Infinity : hit.params.length,
    params: hit.params.map((p) => ({ name: p.name, type: p.type, optional: p.default !== undefined && p.default !== null && p.default !== '', default: p.default })),
  };
}

function describeParams(params) {
  return params.map((p) => (p.optional ? `${p.name} = ${p.default ?? '…'}` : p.name));
}

// A method may exist for years before it accepts the arguments in a newer example. Check
// the count only. A matching signature says nothing about the values passed to it.
function matchingSignature(ctx, sig, got) {
  const { facts } = ctx;
  if (!sig.native || !sig.owner || !facts.target.known) return null;
  return ctx.scan.memo(`arity:${sig.owner}.${sig.name}:${got}`, () => {
    // First release that supports the new count, or the last that accepted an older form.
    for (const step of [1, -1]) {
      for (let idx = facts.index + step; idx >= 0 && idx < facts.versions.length; idx += step) {
        const hit = facts.resolve(sig.owner, sig.name, { idx, kinds: ['method'] });
        if (!hit || hit.hidden || hit.compat || hit.via) continue;
        const other = nativeSignature(sig.name, hit);
        if (got < other.min || got > other.max) continue;
        const params = describeParams(other.params);
        if (other.max === Infinity) params.push('...');
        return {
          godot: facts.versions[idx].id, min: other.min, max: Number.isFinite(other.max) ? other.max : null,
          signature: `${sig.name}(${params.join(', ')})`,
        };
      }
    }
    return null;
  });
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function expectation(sig) {
  const names = describeParams(sig.params);
  const list = names.length ? ` (${joinList(names.map(tick))})` : '';
  if (sig.max === 0) return 'takes no arguments';
  if (sig.min === sig.max) return `takes ${plural(sig.min, 'argument')}${list}`;
  if (sig.max === Infinity) return `needs at least ${plural(sig.min, 'argument')}${list}`;
  return `takes ${sig.min} to ${sig.max} arguments${list}`;
}

// ---------------------------------------------------------------------------
// Source helpers

function lineStart(src, offset) {
  return src.lastIndexOf('\n', offset - 1) + 1;
}

/** The statement is the only thing on its line, so it can become two lines. */
function aloneOnLine(src, node) {
  return /^[ \t]*$/.test(src.slice(lineStart(src, node.s), node.s));
}

function indentOf(src, node) {
  return /^[ \t]*/.exec(src.slice(lineStart(src, node.s)))[0];
}

function sameChain(a, b) {
  const key = (e) => (e.type === 'Name' ? e.name : e.type === 'Attr' ? `${key(e.obj)}.${e.name}` : e.type === 'Self' ? 'self' : null);
  const ka = key(a);
  return ka !== null && ka === key(b);
}

const isVelocity = (e) => (e.type === 'Name' && e.name === 'velocity') || (e.type === 'Attr' && e.name === 'velocity' && e.obj.type === 'Self');

// The up direction Godot 4 already uses: written as the constant or spelled out.
const DEFAULT_UP = /^(?:Vector[23]\.UP|Vector2\(\s*0(?:\.0*)?\s*,\s*-1(?:\.0*)?\s*\)|Vector3\(\s*0(?:\.0*)?\s*,\s*1(?:\.0*)?\s*,\s*0(?:\.0*)?\s*\))$/;
const G3_BODIES = new Set(['KinematicBody2D', 'KinematicBody']);

// ---------------------------------------------------------------------------
// A002

defineRule({
  id: 'A002',
  family: 'A',
  title: 'Wrong number of arguments',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: '`lerp(a, b)` without the weight, `tween_property(obj, "p", v)` without the duration, `add_child(a, b, c, d)`: a call that passes fewer or more arguments than the function takes.',
  why: 'Godot checks the argument count of every call it can resolve, and a mismatch is a parse error that stops the whole script from loading. A method can keep its name while the arguments it accepts change between releases.',
  supersedes: [],
  check(ctx, rule) {
    for (const call of ctx.nodes('Call')) {
      const sig = signatureOf(ctx, call);
      if (!sig) continue;
      const got = call.args.length;
      if (got >= sig.min && got <= sig.max) continue;
      const missing = got < sig.min;
      const where = sig.owner && !sig.owner.startsWith('@') ? ` on ${tick(sig.owner)}` : '';
      const target = classDocsUrl(ctx.target, sig.owner ?? 'GDScript');
      const extra = got - (Number.isFinite(sig.max) ? sig.max : got);
      const match = missing ? null : matchingSignature(ctx, sig, got);
      let hint;
      if (match) {
        hint = `Godot ${match.godot} lists ${tick(match.signature)}. For Godot ${ctx.target.label}, check which behavior depends on the extra ${extra === 1 ? 'argument' : 'arguments'} and preserve it in the rewrite.`;
      } else if (missing) {
        hint = `Add ${plural(sig.min - got, 'missing argument')}: ${tick(`${sig.name}(${describeParams(sig.params).join(', ')})`)}.`;
      } else {
        hint = `Drop the last ${extra === 1 ? 'argument' : `${extra} arguments`}. If the call is from Godot 3, the signature changed: check the class reference for ${tick(`${sig.name}()`)}.`;
      }
      ctx.report(rule, {
        s: call.callee.type === 'Attr' ? call.callee.nameTok.s : call.callee.s,
        e: call.e,
        message: `${tick(`${sig.name}()`)}${where} ${expectation(sig)}, but this call passes ${got}.${match ? ` Godot ${match.godot} accepts this argument count.` : ''}`,
        fix: { tier: 'review', note: hint },
        facts: { call: sig.name, owner: sig.owner, expected: { min: sig.min, max: Number.isFinite(sig.max) ? sig.max : null }, got, ...(match ? { matchingSignature: match } : {}) },
        docs: match ? [target, classDocsUrl(match.godot, sig.owner)] : sig.native ? [target] : [],
      });
    }
  },
});

// ---------------------------------------------------------------------------
// V005: Godot 3 call signatures

const TWEEN_ONLY = new Set([
  'interpolate_property', 'interpolate_method', 'interpolate_callback', 'interpolate_deferred_callback',
  'follow_property', 'follow_method', 'targeting_property', 'targeting_method',
]);
const TWEEN_LOOSE = new Set(['start', 'stop_all', 'remove_all', 'reset_all', 'resume_all', 'is_active', 'set_active']);
const SIGNAL_CALLS = new Set(['connect', 'disconnect', 'is_connected']);
const isString = (e) => e?.type === 'Literal' && (e.kind === 'string' || e.kind === 'stringname');

/** `move_and_slide(velocity, Vector2.UP)` and its relatives. */
function moveAndSlide(ctx, rule, call, c) {
  if (call.args.length === 0) return;
  const hit = call._call?.hit;
  if (hit) {
    if (hit.source !== 'native' || hit.kind !== 'method' || !Array.isArray(hit.params) || hit.params.length !== 0) return;
  } else if (!(c.recv === null || c.recv?.type === 'Self') || !G3_BODIES.has(ctx.model.extendsDecl?.value)) {
    return; // the Godot 3 base class is not a class yet, so the call does not resolve
  }
  const src = ctx.ast.src;
  const [motion, up, ...rest] = call.args;
  const parent = call._p;
  const stmt = parent?.type === 'Assign' && parent.op === '=' && parent.value === call && isVelocity(parent.target) ? parent
    : parent?.type === 'ExprStmt' ? parent : null;
  const defaultUp = !up || DEFAULT_UP.test(ctx.text(up));
  const floating = !up;
  let edits;
  if (stmt && defaultUp && rest.length === 0 && aloneOnLine(src, stmt)) {
    const keeps = stmt.type === 'Assign' && sameChain(stmt.target, motion) ? '' : stmt.type === 'Assign' || !isVelocity(motion) ? `velocity = ${ctx.text(motion)}\n${indentOf(src, stmt)}` : '';
    edits = [{ s: stmt.s, e: stmt.e, text: `${keeps}move_and_slide()` }];
  }
  const notes = ['Godot 4 reads and writes the `velocity` property: set it, call `move_and_slide()` with no arguments, and read `velocity` afterwards.'];
  if (up && !defaultUp) notes.push(`Set \`up_direction = ${ctx.text(up)}\` once (it defaults to \`Vector2.UP\`).`);
  if (floating) notes.push('The Godot 3 call had no up vector, which means top-down movement: set `motion_mode = CharacterBody2D.MOTION_MODE_FLOATING` in `_ready()` or the inspector.');
  if (rest.length) notes.push('The extra arguments became properties: `stop_on_slope` is `floor_stop_on_slope`, `max_slides` and `floor_max_angle` keep their names, and `infinite_inertia` is gone.');
  ctx.report(rule, {
    s: call.callee.type === 'Attr' ? call.callee.nameTok.s : call.callee.s, e: call.e,
    message: `\`move_and_slide()\` takes no arguments in Godot 4; this call passes ${call.args.length}, the Godot 3 form.`,
    fix: { tier: 'review', note: notes.join(' '), edits },
    facts: { call: 'move_and_slide', arguments: call.args.length },
    docs: [classDocsUrl(ctx.target, 'CharacterBody2D', 'class-characterbody2d-method-move-and-slide')],
  });
}

function moveAndSlideWithSnap(ctx, rule, call, c) {
  ctx.report(rule, {
    s: c.nameTok.s, e: call.e,
    message: '`move_and_slide_with_snap()` is Godot 3. Godot 4 has no such method: the snap became the `floor_snap_length` property.',
    fix: { tier: 'review', note: 'Set `floor_snap_length` to the length of the old snap vector (for example `floor_snap_length = 16.0`), set `velocity`, and call `move_and_slide()`. To jump, set `velocity.y` and the snap is ignored while the body leaves the floor.' },
    facts: { call: c.name },
  });
}

/** The arguments of the Godot 3 `connect("sig", target, "method", [binds], flags)` as one Godot 4 argument list. */
function connectFix(ctx, call, c) {
  const [, target, method, binds, flags] = call.args;
  const name = method.value;
  const model = ctx.model;
  const handler = /^[A-Za-z_]\w*$/.test(name) && target.type === 'Self' && ctx.resolver.lookupMember(model, name).kind === 'func' ? name : `Callable(${ctx.text(target)}, ${ctx.text(method)})`;
  let bound = handler;
  if (binds && !(binds.type === 'ArrayLit' && binds.items.length === 0)) {
    bound = binds.type === 'ArrayLit' ? `${handler}.bind(${binds.items.map((i) => ctx.text(i)).join(', ')})` : `${handler}.bindv(${ctx.text(binds)})`;
  }
  const text = flags ? `${bound}, ${ctx.text(flags)}` : bound;
  return { s: target.s, e: call.args[call.args.length - 1].e, text, handler };
}

function oldConnect(ctx, rule, call, c) {
  if (call.args.length < 3 || call.args.length > 5) return;
  if (!isString(call.args[0]) || !isString(call.args[2])) return;
  if (call._call?.hit?.source === 'script') return; // the project's own connect(), not Object.connect()
  const edit = connectFix(ctx, call, c);
  const method = call.args[2].value;
  const signal = call.args[0].value;
  const emitter = c.recv ? `${ctx.text(c.recv)}.` : '';
  const direct = c.name === 'connect' ? ` The usual Godot 4 form puts the signal first: \`${emitter}${signal}.connect(${edit.text})\`.` : '';
  ctx.report(rule, {
    s: c.nameTok.s, e: call.e,
    message: `\`${c.name}("${call.args[0].value}", target, "${method}")\` is the Godot 3 form; Godot 4 takes a Callable instead of an object and a method name.`,
    fix: {
      tier: 'review',
      note: `Pass a Callable instead of the object and the method name: \`${edit.text}\`.${direct}`,
      edits: [{ s: edit.s, e: edit.e, text: edit.text }],
    },
    facts: { call: c.name, signal: call.args[0].value, method },
    docs: [docsUrl(ctx.target, 'getting_started/step_by_step/signals.html')],
  });
}

function inputHandled(ctx, rule, call, c) {
  const obj = call.callee.obj;
  if (obj.type !== 'Call' || obj.args.length !== 0 || calleeOf(obj).name !== 'get_tree' || calleeOf(obj).recv) return;
  if (ctx.facts.resolve('SceneTree', 'set_input_as_handled')) return;
  ctx.report(rule, {
    s: obj.s, e: call.e,
    message: '`get_tree().set_input_as_handled()` is Godot 3. In Godot 4 the viewport handles input: `get_viewport().set_input_as_handled()`.',
    fix: { tier: 'review', note: 'Call `get_viewport().set_input_as_handled()`.', edits: [{ s: obj.s, e: obj.e, text: 'get_viewport()' }] },
    facts: { call: c.name },
  });
}

function looksLikeTween(ctx, recv) {
  if (!recv) return false;
  if (recv._t?.k === 'inst' && recv._t.name === 'Tween' && !recv._t.weak) return true;
  const text = recv.type === 'Name' ? recv.name : recv.type === 'Attr' ? recv.name : recv.type === 'NodePath' || recv.type === 'Unique' ? recv.raw : '';
  return /tween/i.test(text);
}

function oldTween(ctx, rule, call, c) {
  const name = c.name;
  if (TWEEN_ONLY.has(name)) {
    if (ctx.facts.classesWithMember(name).length) return;
  } else if (TWEEN_LOOSE.has(name)) {
    if (!looksLikeTween(ctx, c.recv) || ctx.facts.resolve('Tween', name)) return;
  } else return;
  let note = 'Godot 4 has no Tween node: `create_tween()` makes a Tween that starts by itself. Queue the animation with `tween_property(object, "property", final_value, duration)`.';
  if (name === 'interpolate_property' && call.args.length >= 5) {
    const [obj, prop, from, to, dur] = call.args.map((a) => ctx.text(a));
    note = `Replace it with \`create_tween().tween_property(${obj}, ${prop}, ${to}, ${dur})\`. Godot 4 tweens from the current value: set \`${obj}.${prop.replace(/^["']|["']$/g, '')} = ${from}\` first if the start matters.`;
  } else if (name === 'start') {
    note = 'Delete the call: a Godot 4 tween starts as soon as it is created.';
  }
  ctx.report(rule, {
    s: c.nameTok.s, e: call.e,
    message: `\`${name}()\` is the Godot 3 Tween node API; Godot 4 tweens are objects made with \`create_tween()\`.`,
    fix: { tier: 'review', note },
    facts: { call: name },
    docs: [classDocsUrl(ctx.target, 'Tween')],
  });
}

defineRule({
  id: 'V005',
  family: 'V',
  title: 'Godot 3 call signature',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: '`move_and_slide(velocity, Vector2.UP)`, `connect("sig", self, "method")`, `get_tree().set_input_as_handled()`, `tween.interpolate_property(...)`: a call that has a different shape in Godot 4.',
  why: 'The name still exists (or looks like it should) but the arguments changed in 4.0, so the script fails to parse or the call does nothing. Each has a direct Godot 4 form, but it is a rewrite, not a rename.',
  supersedes: ['A001', 'A002'],
  languages: ['gdscript'],
  check(ctx, rule) {
    for (const call of ctx.nodes('Call')) {
      const c = calleeOf(call);
      if (!c.name) continue;
      if (c.name === 'move_and_slide') moveAndSlide(ctx, rule, call, c);
      else if (c.name === 'move_and_slide_with_snap') moveAndSlideWithSnap(ctx, rule, call, c);
      else if (SIGNAL_CALLS.has(c.name)) oldConnect(ctx, rule, call, c);
      else if (c.name === 'set_input_as_handled' && c.node.type === 'Attr') inputHandled(ctx, rule, call, c);
      else oldTween(ctx, rule, call, c);
    }
  },
});
