// T014: an assert() that does the work.
//
// A game exported in release mode skips every `assert`, and skips all of it: the condition is
// not evaluated either (the class reference for @GDScript.assert says the code inside it only runs
// in debug builds or from the editor, and that the project "will behave differently when exported
// in release mode" if it has side effects). `assert(inventory.remove_item(item))` removes the item in the
// editor and in a debug export, and never removes it in the exported game.
//
// The rule asks of each call inside an assert whether it changes something. It answers from what
// the project says: a function of the project changes something when its body assigns to a
// member or to a variable the whole script can see, or calls something that does (followed up to
// a few calls deep); an engine method does when the facts do not mark it `const` and its name
// is a verb that changes things (`pop_back`, `erase`, `connect`, `change_scene_to_file` ...).
// A method no script and no engine class has is judged by its name alone, at lower confidence.

import { forEachChild, walk } from '../gdscript/parser.mjs';
import { VALUE_TYPES } from '../analysis/builtins.mjs';
import { defineRule } from './registry.mjs';
import { backtick, calleeOf, classDocsUrl, eolOf, indentAt, isTestFile, joinList, ownLines } from './util.mjs';

/** The first word of a name that says it changes something: `remove_item`, `pop_back`, `connect`. */
const CHANGES = /^(add|append|push|pop|remove|erase|insert|clear|set|free|queue_free|emit|emit_signal|connect|disconnect|listen|bind|accept|poll|join|leave|wait|play|stop|start|shuffle|sort|resize|reverse|fill|move|apply|spawn|create|load|save|open|close|write|store|reset|update|delete|instantiate|take|use|consume|decrement|increment|change|make|kill|hurt|damage|heal|equip|unequip|drop|pick|buy|sell|unlock|lock|spend|give|send|reload|restart|pause|resume|register|unregister|enqueue|dequeue|attach|detach|toggle|swap|reparent|rename|submit|activate|deactivate|enable|disable|trigger|fire|shoot|transition)(_|$)/;

/** For a static engine method (`FileAccess.open` only reads) the name has to be plainer still. */
const CHANGES_STATIC = /^(make|remove|rename|copy|set|write|save|delete|move|kill|delay)(_|$)/;

const MAX_DEPTH = 5;

/** Every function of the project's own scripts (inner classes too) by name. */
function functionsByName(scan) {
  return scan.memo('t014:functions', () => {
    const byName = new Map();
    const add = (file, model) => {
      for (const [name, fn] of model.funcs) {
        if (fn.bodiless) continue;
        if (!byName.has(name)) byName.set(name, []);
        byName.get(name).push({ file, model, fn });
      }
      for (const inner of model.inner.values()) add(file, inner);
    };
    for (const file of scan.project.scripts.values()) if (!file.thirdParty && file.model) add(file, file.model);
    return byName;
  });
}

/** The script file a class model was read from. */
const fileOfModel = (scan, model) => scan.project.scripts.get(model.path) ?? null;

/**
 * The names a function declares for itself: local variables, loop variables, match bindings, lambda
 * parameters, and the parameters that are copies (numbers, vectors, strings). A parameter that is an
 * object, an Array or a Dictionary is the caller's own: changing it changes what the caller holds,
 * so it does not count as local. A parameter without a type might be either, and counts as local.
 */
function localNames(fn) {
  const names = new Set();
  for (const p of fn.params) {
    const type = p.typeRef?.name;
    const reference = !!type && type !== 'Variant' && type !== 'void' && (!VALUE_TYPES.has(type) || type === 'Array' || type === 'Dictionary');
    if (!reference) names.add(p.name);
  }
  for (const stmt of fn.body) {
    walk(stmt, (n) => {
      if (n.type === 'VarDecl') names.add(n.name);
      else if (n.type === 'For') names.add(n.varName);
      else if (n.type === 'PatternBind') names.add(n.name);
      else if (n.type === 'Lambda') for (const p of n.params) names.add(p.name);
      return true;
    });
  }
  return names;
}

/** The thing an expression starts from: `self` or a name (`items` in `items[0].x`, `self.items.size()`). */
function rootOf(e) {
  let n = e;
  while (n) {
    if (n.type === 'Attr' || n.type === 'Index') n = n.obj;
    else if (n.type === 'Call') n = n.callee;
    else if (n.type === 'Self') return { self: true };
    else if (n.type === 'Name') return { name: n.name };
    else return null;
  }
  return null;
}

/** Methods that hand back a copy: changing the copy changes nothing anyone else holds. */
const COPIES = /^(duplicate|duplicate_deep|slice|map|filter|keys|values|split|get_children|to_[a-z_0-9]+)$/;

/** An object made on the spot (`ConfigFile.new()`, `[]`, `Vector2(1, 2)`, `list.duplicate()`). */
function isTemporary(e) {
  if (e.type === 'ArrayLit' || e.type === 'DictLit' || e.type === 'Literal') return true;
  if (e.type !== 'Call') return false;
  const c = e.callee;
  if (c.type === 'Attr') return c.name === 'new' || COPIES.test(c.name);
  return c.type === 'Name' && (VALUE_TYPES.has(c.name) || c.name === 'Array' || c.name === 'Dictionary');
}

/** Whether an engine method changes the object (or the machine) it is called on, going by the facts and its name. */
function nativeChanges(hit, name) {
  if (hit?.kind !== 'method') return false;
  const flags = hit.flags ?? '';
  if (/\bconst\b/.test(flags)) return false;
  return (/\bstatic\b/.test(flags) ? CHANGES_STATIC : CHANGES).test(name);
}

const short = (text) => (text.length > 40 ? `${text.slice(0, 37)}...` : text);

/** What a project function changes: `{ why, rel, line }` for the first thing it does, or null. */
function effectOf(scan, entry, depth, stack) {
  const cache = scan.memo('t014:effects', () => new Map());
  if (cache.has(entry.fn)) return cache.get(entry.fn);
  if (depth > MAX_DEPTH || stack.has(entry.fn)) return null;
  stack.add(entry.fn);
  const found = readBody(scan, entry, depth, stack);
  stack.delete(entry.fn);
  if (found || stack.size === 0) cache.set(entry.fn, found);
  return found;
}

function readBody(scan, entry, depth, stack) {
  const { file, model, fn } = entry;
  const ctx = scan.context(file);
  ctx.nodes('Call'); // gives the expressions their types
  const locals = localNames(fn);
  const scope = { model, locals, depth: depth + 1, stack, strict: true };
  let found = null;
  const note = (node, why) => { found ??= { why, rel: file.rel, line: file.position(node.s).line }; };

  const visit = (node) => {
    if (found || node.type === 'Lambda') return false;
    if (node.type === 'Assign') {
      if (sharedRoot(node.target, locals)) note(node, `assigns ${backtick(short(ctx.text(node.target)))}`);
    } else if (node.type === 'Call' && !node.callee.keyword) {
      const verdict = judgeCall(ctx, node, scope);
      if (verdict) {
        const c = calleeOf(node);
        const target = c.recv ? `${short(ctx.text(c.recv))}.${c.name}()` : `${c.name}()`;
        note(node, `calls ${backtick(target)}${verdict.sub ? `, which ${verdict.sub.why}` : ''}`);
      }
    }
    return true;
  };
  for (const stmt of fn.body) walk(stmt, visit);
  return found;
}

/** True when the expression starts from something other than a variable of the function: a member, an autoload, `self`. */
function sharedRoot(e, locals) {
  const root = rootOf(e);
  return !!root && (root.self || !locals.has(root.name));
}

/**
 * Whether a method called on a receiver of unknown type changes something, going by its name
 * alone: `{ sub, native, sure }`, or null. `sure` when every function (or engine method) of that
 * name does. `strict` asks for `sure`.
 */
function byName(scan, name, scope) {
  const own = functionsByName(scan).get(name);
  if (own?.length) {
    const effects = own.map((entry) => effectOf(scan, entry, scope.depth, scope.stack));
    const first = effects.find(Boolean);
    const sure = effects.every(Boolean);
    return first && (sure || !scope.strict) ? { sub: first, sure } : null;
  }
  const { facts } = scan.project;
  const hits = facts.classesWithMember(name).map((cls) => facts.resolve(cls, name)).filter((h) => h?.kind === 'method');
  if (hits.length) {
    const changing = hits.filter((h) => nativeChanges(h, name));
    const sure = changing.length === hits.length;
    return changing.length && (sure || !scope.strict) ? { native: changing[0], sure } : null;
  }
  return !scope.strict && CHANGES.test(name) ? { sure: false } : null;
}

/**
 * What a call does to the project: `{ how: 'script' | 'native' | 'guess', sub?, native?, sure }`, or
 * null when it changes nothing. In a function body (`scope.locals`) only a call on something the
 * function did not make itself counts; in an assert any call does.
 */
function judgeCall(ctx, call, scope) {
  const { scan } = ctx;
  const c = calleeOf(call);
  if (!c.name) return null;
  const ofScript = (member) => {
    const owner = fileOfModel(scan, member.owner);
    const sub = owner && effectOf(scan, { file: owner, model: member.owner, fn: member.node }, scope.depth, scope.stack);
    return sub ? { how: 'script', sub, sure: true } : null;
  };
  if (!c.recv || c.recv.type === 'Self') {
    const member = ctx.resolver.lookupMember(scope.model, c.name);
    if (member.source === 'script' && member.kind === 'func') return ofScript(member);
    if (member.source === 'native' && nativeChanges(member, c.name)) return { how: 'native', native: member, sure: true };
    return null;
  }
  if (isTemporary(c.recv) || (scope.locals && !sharedRoot(c.recv, scope.locals))) return null;
  const t = c.recv._t;
  let member = null;
  if (t?.model) member = ctx.resolver.lookupMember(t.model, c.name);
  else if ((t?.k === 'inst' || t?.k === 'class') && ctx.facts.hasClass(t.name)) {
    const hit = ctx.facts.resolve(t.name, c.name);
    if (hit) member = { ...hit, source: 'native' };
  }
  if (member?.source === 'script' && member.kind === 'func') return ofScript(member);
  if (member?.source === 'native' && member.kind === 'method') return nativeChanges(member, c.name) ? { how: 'native', native: member, sure: true } : null;
  if (member?.kind) return null; // a variable, a signal or a constant of the receiver: not a call we can judge
  const verdict = byName(scan, c.name, scope);
  if (!verdict) return null;
  return { how: verdict.sub ? 'script' : verdict.native ? 'native' : 'guess', sub: verdict.sub, native: verdict.native, sure: verdict.sure };
}

/** The calls in `expr` that change something, outermost first and in the order they run; a call inside one of them is part of it. */
function effectsIn(ctx, expr) {
  const found = [];
  walk(expr, (node) => {
    if (node.type === 'Lambda') return false;
    if (node.type !== 'Call' || node.callee.keyword) return true;
    const verdict = judgeCall(ctx, node, { model: ctx.model, depth: 0, stack: new Set(), strict: false });
    if (!verdict) return true;
    const whole = ctx.text(node);
    found.push({ call: node, name: calleeOf(node).name, text: whole.length <= 50 ? whole : `${ctx.text(node.callee)}(${node.args.length ? '...' : ''})`, ...verdict });
    return false;
  });
  return found;
}

/** True when `target` runs whenever `expr` is evaluated: not behind the right side of `and`/`or` or a branch of `if ... else`. */
function alwaysRuns(expr, target) {
  if (expr === target) return true;
  if (expr.type === 'Lambda') return false;
  if (expr.type === 'Binary' && (expr.op === 'and' || expr.op === 'or')) return alwaysRuns(expr.left, target);
  if (expr.type === 'Ternary') return alwaysRuns(expr.cond, target);
  let found = false;
  forEachChild(expr, (c) => { if (!found && alwaysRuns(c, target)) found = true; });
  return found;
}

/** A name for a variable in `fn` that nothing else there, in the script or in an autoload uses, and no earlier fix of this scan took. */
function freeName(ctx, fn, bases) {
  const used = ctx.scan.memo('t014:names', () => new Map());
  if (!used.has(fn)) {
    const taken = new Set(ctx.resolver.chain(ctx.model).models.flatMap((m) => [...m.vars.keys(), ...m.consts.keys(), ...m.funcs.keys(), ...m.signals.keys()]));
    for (const name of ctx.project.autoloads.keys()) taken.add(name);
    for (const p of fn.params) taken.add(p.name);
    for (const stmt of fn.body) walk(stmt, (n) => { if (n.type === 'Name' || n.type === 'VarDecl') taken.add(n.name); return true; });
    used.set(fn, taken);
  }
  const taken = used.get(fn);
  for (const base of bases) {
    for (let i = 1; ; i++) {
      const name = i === 1 ? base : `${base}${i}`;
      if (taken.has(name)) continue;
      taken.add(name);
      return name;
    }
  }
  return null;
}

/**
 * The edit that does the work before the assert: the one call that changes something goes into a
 * variable and the assert reads the variable; with several calls, or one that does not always
 * run, the whole condition goes into the variable. Null when the assert shares its line with
 * other code.
 */
function hoistEdit(ctx, assertCall, effects) {
  const stmt = assertCall._p;
  const fn = assertCall._fn;
  if (!fn || assertCall._lambda || stmt?.type !== 'ExprStmt' || stmt.expr !== assertCall) return null;
  if (!ownLines(ctx, stmt.s, stmt.e)) return null;
  const [condition, message] = assertCall.args;
  const rest = message ? `, ${ctx.text(message)}` : '';
  const indent = indentAt(ctx.file, stmt.s);
  const eol = eolOf(ctx.file);
  let text;
  if (effects.length === 1 && alwaysRuns(condition, effects[0].call)) {
    const { call } = effects[0];
    const parent = call._p;
    const other = parent?.type === 'Binary' && (parent.op === '==' || parent.op === '!=') ? (parent.left === call ? parent.right : parent.left) : null;
    const isError = !!other && /^(Error\.)?OK$/.test(ctx.text(other));
    const name = freeName(ctx, fn, [isError ? 'err' : 'result']);
    const before = ctx.file.src.slice(condition.outerS ?? condition.s, call.s);
    const after = ctx.file.src.slice(call.e, condition.outerE ?? condition.e);
    text = `var ${name} = ${ctx.text(call)}${eol}${indent}assert(${before}${name}${after}${rest})`;
  } else {
    const name = freeName(ctx, fn, ['ok']);
    text = `var ${name} = ${ctx.text(condition)}${eol}${indent}assert(${name}${rest})`;
  }
  return [{ s: stmt.s, e: stmt.e, text }];
}

defineRule({
  id: 'T014',
  family: 'T',
  title: 'assert() with a side effect',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: '`assert(inventory.remove_item(item))`, `assert(items.pop_back() == x)`, `assert(connect("done", f) == OK)`: an exported game skips the whole assert, so the call never runs there.',
  why: 'Godot evaluates an assert only in the editor and in debug exports. In a release export the whole statement is skipped, the condition with it, so a call inside an assert never runs: the item is not removed, the signal is not connected, the scene does not change. The game works while you test it and breaks once it is exported. An assert is for checking, so do the work on the line before and assert on what it returned.',
  check(ctx, rule) {
    if (!ctx.model || isTestFile(ctx.file.rel)) return; // test code does not ship, so what an assert skips there is not lost
    for (const call of ctx.nodes('Call')) {
      if (call.callee.type !== 'Name' || call.callee.name !== 'assert' || !call.callee.keyword) continue;
      if (call.args.length < 1 || call.args.length > 2) continue;
      const effects = effectsIn(ctx, call);
      if (!effects.length) continue;
      const [effect, ...more] = effects;

      const name = backtick(`${effect.name}()`);
      let reason;
      if (effect.how === 'script') {
        const at = effect.sub.rel === ctx.file.rel ? `line ${effect.sub.line}` : `${effect.sub.rel}:${effect.sub.line}`;
        reason = `${name} (${at}) ${effect.sub.why}`;
      } else if (effect.how === 'native') {
        const isStatic = /\bstatic\b/.test(effect.native.flags ?? '');
        reason = `${name} changes ${isStatic ? 'files or settings' : `the ${effect.native.owner} it is called on`}`;
      } else {
        reason = `${name} is not defined in this project and its name says it changes something`;
      }
      let message = `An exported game skips \`assert()\` completely, so ${backtick(effect.text)} never runs there. ${reason}: the game works in the editor and breaks once exported.`;
      if (more.length) message += ` The same goes for ${joinList(more.map((m) => backtick(m.text)))}.`;

      const edits = hoistEdit(ctx, call, effects);
      ctx.report(rule, {
        s: call.callee.tok.s, e: call.e,
        confidence: effects.every((e) => e.sure) ? 'high' : 'medium',
        message,
        fix: edits
          ? { tier: 'review', note: 'Do the work on the line before the assert, keep what it returned in a variable, and assert on the variable. The call then runs in every build; the assert is still skipped in release.', edits }
          : { tier: 'manual', note: 'Move the call out of the assert onto its own line, keep what it returned in a variable, and assert on the variable.' },
        facts: { call: effect.name, via: effect.how },
        docs: [classDocsUrl(ctx.target, '@GDScript', 'class-gdscript-method-assert')],
      });
    }
  },
});
