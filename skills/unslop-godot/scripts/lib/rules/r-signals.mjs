// R016: a function connected to a signal that gives it a different number of arguments than
// it takes. The engine's class data lists every signal's parameters, a script lists its own,
// and a connection comes from the scene file (`[connection ...]`) or from code (`x.signal.connect(f)`).
// Godot calls the function with everything the signal passes (plus what `bind` added, minus
// what `unbind` took away); a function that cannot take that many arguments is not run.

import { forEachChild } from '../gdscript/parser.mjs';
import { defineRule } from './registry.mjs';
import { backtick, joinList, tokenGroup, tokenIndexAt } from './util.mjs';

/** What a signal passes: `{ names }`, or null when it cannot be known here. */
function signalParams(ctx, type, name) {
  if (!type || type.k !== 'inst' || type.weak) return null;
  const fromDecl = (decl) => (decl.params.some((p) => p.rest) ? null : { names: decl.params.map((p) => p.name) });
  const fromEngine = (cls) => {
    if (!cls || !ctx.facts.hasClass(cls)) return null;
    const hit = ctx.facts.resolve(cls, name);
    return hit?.kind === 'signal' && Array.isArray(hit.params) ? { names: hit.params.map((p) => p.name) } : null;
  };
  if (type.model) {
    const { models, native } = ctx.resolver.chain(type.model);
    for (const m of models) {
      const decl = m.signals.get(name);
      if (decl) return fromDecl(decl);
    }
    return fromEngine(native);
  }
  return fromEngine(type.name);
}

/** How many arguments a function can be called with: `{ min, max }`. */
function arity(fn) {
  const rest = fn.params.some((p) => p.rest);
  const plain = fn.params.filter((p) => !p.rest);
  return { min: plain.filter((p) => !p.default).length, max: rest ? Infinity : plain.length };
}

/** Peel `.bind(a, b)` and `.unbind(n)` off a handler: `{ base, binds, unbinds }`, or null when it cannot be counted. */
function peel(expr) {
  let binds = 0;
  let unbinds = 0;
  let e = expr;
  while (e.type === 'Call' && e.callee.type === 'Attr' && (e.callee.name === 'bind' || e.callee.name === 'unbind')) {
    if (e.callee.name === 'bind') binds += e.args.length;
    else if (e.args[0]?.type === 'Literal' && e.args[0].kind === 'int') unbinds += Number(e.args[0].raw);
    else return null;
    e = e.callee.obj;
  }
  return { base: e, binds, unbinds };
}

/** The function in this script a handler expression names, or null. */
function handlerFunc(ctx, base) {
  let name = null;
  if (base.type === 'Name') name = base.name;
  else if (base.type === 'Attr' && base.obj.type === 'Self') name = base.name;
  else if (base.type === 'Call' && base.callee.type === 'Name' && base.callee.name === 'Callable' && base.args[0]?.type === 'Self' && base.args[1]?.type === 'Literal' && base.args[1].kind === 'string') name = base.args[1].value;
  if (!name) return null;
  const fn = ctx.model.funcs.get(name);
  return fn && !fn.bodiless ? fn : null;
}

/** Every connection written in code: `{ fn | lambda, count, params, signal, line, binds }`. */
function codeConnections(ctx) {
  const out = [];
  for (const call of ctx.nodes('Call')) {
    const c = call.callee;
    if (c.type === 'Name' ? c.name !== 'connect' : c.type !== 'Attr' || c.name !== 'connect') continue;
    if (call._cls?.type === 'ClassDecl') continue; // an inner class has its own functions
    const first = call.args[0];
    const named = first?.type === 'Literal' && (first.kind === 'string' || first.kind === 'stringname');
    let type = null;
    let signal = null;
    let handlerArg = null;
    if (named) {
      // `connect("signal", f)` on self or on a typed object
      signal = first.value;
      handlerArg = call.args[1];
      type = c.type === 'Name' || c.obj.type === 'Self' ? selfType(ctx) : c.obj._t;
    } else if (c.type === 'Attr' && c.obj.type === 'Attr') {
      // `body.signal.connect(f)`
      signal = c.obj.name;
      handlerArg = first;
      type = c.obj.obj.type === 'Self' ? selfType(ctx) : c.obj.obj._t;
    } else if (c.type === 'Attr' && c.obj.type === 'Name') {
      // `signal.connect(f)` for a signal this script declares
      signal = c.obj.name;
      handlerArg = first;
      type = selfType(ctx);
    } else continue;
    if (!handlerArg || !signal) continue;
    const peeled = peel(handlerArg);
    if (!peeled) continue;
    const params = signalParams(ctx, type, signal);
    if (!params) continue;
    const binds = peeled.binds - peeled.unbinds;
    const use = { count: params.names.length + binds, params, signal, line: ctx.file.position(call.s).line, binds };
    if (peeled.base.type === 'Lambda') { out.push({ ...use, lambda: peeled.base }); continue; }
    const fn = handlerFunc(ctx, peeled.base);
    if (fn) out.push({ ...use, fn });
  }
  return out;
}

/** The type of `self` in a script: its own signals, then its engine base class. */
function selfType(ctx) {
  const { native } = ctx.resolver.chain(ctx.model);
  return native ? { k: 'inst', name: native, model: ctx.model } : null;
}

/** Every `[connection]` of a scene whose target function is in a script of the project. */
function sceneConnections(scan, scene) {
  const out = [];
  const { project } = scan;
  const trees = project.trees;
  const tree = trees.tree(scene.res);
  if (!tree.root) return out;
  for (const c of scene.parsed.connections) {
    if (!c.method) continue;
    const from = trees.resolve(tree.root, c.from).node;
    const to = trees.resolve(tree.root, c.to).node;
    if (!from || !to || from.unknown || to.unknown || to.scriptEmbedded || !to.scriptRes) continue;
    const script = project.scripts.get(to.scriptRes);
    const fn = script?.model.funcs.get(c.method);
    if (!fn || fn.bodiless) continue;
    const binds = c.attrs.get('binds')?.value;
    const unbinds = c.attrs.get('unbinds')?.value;
    if ((c.attrs.has('binds') && !Array.isArray(binds)) || (c.attrs.has('unbinds') && typeof unbinds !== 'number')) continue;
    let type = null;
    const fromScript = from.scriptRes ? project.scripts.get(from.scriptRes) : null;
    if (fromScript) type = { k: 'inst', name: scan.resolver.chain(fromScript.model).native ?? from.type ?? 'Node', model: fromScript.model };
    else if (from.type) type = { k: 'inst', name: from.type };
    const params = signalParams({ facts: project.facts, resolver: scan.resolver }, type, c.signal);
    if (!params) continue;
    const extra = (Array.isArray(binds) ? binds.length : 0) - (typeof unbinds === 'number' ? unbinds : 0);
    out.push({ script, fn, count: params.names.length + extra, params, signal: c.signal, where: `${scene.rel}:${c.line}`, binds: extra });
  }
  return out;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The text of `fn`'s parameter list: the tokens of `(` and `)`. */
function paramParens(ast, fn) {
  const toks = ast.tokens;
  const open = tokenIndexAt(ast, fn.nameTok.e);
  if (toks[open]?.v !== '(') return null;
  const group = tokenGroup(toks, open);
  return group ? { open: toks[open], close: toks[group.close] } : null;
}

const mentions = (body, name) => {
  let found = false;
  const visit = (n) => {
    if (found) return;
    if (n.type === 'Name' && n.name === name) { found = true; return; }
    forEachChild(n, visit);
  };
  for (const stmt of body) visit(stmt);
  return found;
};

/** The edit that gives `fn` the parameters its signal passes, or null when the names do not line up. */
function addParams(file, fn, names, count) {
  if (fn.params.length >= count || fn.params.some((p) => p.rest || p.default)) return null;
  const bare = (n) => n.replace(/^_/, '');
  for (let i = 0; i < fn.params.length; i++) {
    const at = names.findIndex((n) => bare(n) === bare(fn.params[i].name));
    if (at !== -1 && at !== i) return null; // the function names a different argument than the one in that place
  }
  const parens = paramParens(file.ast, fn);
  if (!parens) return null;
  const taken = new Set(fn.params.map((p) => bare(p.name)));
  const wanted = names.slice(fn.params.length, count);
  if (wanted.length !== count - fn.params.length || wanted.some((n) => taken.has(bare(n)) || !/^[A-Za-z]\w*$/.test(bare(n)))) return null;
  const added = wanted.map((n) => (mentions(fn.body, n) ? n : `_${bare(n)}`));
  if (!fn.params.length) return { s: parens.open.e, e: parens.open.e, text: added.join(', ') };
  const last = fn.params[fn.params.length - 1];
  return { s: last.e, e: last.e, text: `, ${added.join(', ')}` };
}

defineRule({
  id: 'R016',
  family: 'R',
  title: 'Handler takes a different number of arguments than the signal gives',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  languages: ['gdscript', 'scene'],
  summary: 'A function connected to a signal (in code or in the scene) that takes fewer or more arguments than the signal passes: `func _on_body_entered():` for body_entered, or `func _on_pressed(id)` for pressed.',
  why: 'A signal calls its handler with all of its arguments, plus what bind() adds. A handler that takes fewer or more than that is not run, so the button, the hit or the pickup does nothing, and the only sign is a line in the console.\n\nWhen the signal fires Godot prints "Error calling from signal \'text_changed\' to callable ... Method expected 0 arguments, but called with 1" (the exact wording differs a little between versions) and the function body never executes. A parameter with a default value may be left out. Models write handlers from memory of other signals.',
  checkProject(scan, rule, files) {
    const byFunc = new Map(); // FuncDecl -> { file, uses }
    const lambdas = [];
    const add = (file, use) => {
      const key = use.fn;
      if (!byFunc.has(key)) byFunc.set(key, { file, fn: key, uses: [] });
      byFunc.get(key).uses.push(use);
    };
    for (const file of files) {
      const ctx = scan.context(file);
      for (const use of codeConnections(ctx)) {
        if (use.lambda) lambdas.push({ file, ...use });
        else add(file, { ...use, where: `${file.rel}:${use.line}` });
      }
    }
    for (const scene of scan.project.ownScenes()) {
      if (!scene.isScene || !scene.parsed.connections.length) continue;
      for (const use of sceneConnections(scan, scene)) {
        const file = use.script;
        if (file.thirdParty) continue;
        add(file, use);
      }
    }
    for (const { file, fn, uses } of byFunc.values()) {
      if (file.thirdParty) continue;
      const { min, max } = arity(fn);
      const bad = uses.filter((u) => u.count < min || u.count > max);
      if (!bad.length) continue;
      const ctx = scan.context(file);
      const first = bad[0];
      const counts = [...new Set(bad.map((u) => u.count))];
      const takes = max === Infinity ? `at least ${plural(min, 'argument')}` : min === max ? (max === 0 ? 'no arguments' : plural(max, 'argument')) : `${min} to ${max} arguments`;
      const sigN = first.params.names.length;
      const bound = first.binds > 0 ? ` and the connection binds ${first.binds} more` : first.binds < 0 ? ` and the connection drops ${-first.binds}` : '';
      const gives = `${backtick(first.signal)} passes ${sigN === 0 ? 'none' : `${sigN} (${first.params.names.map(backtick).join(', ')})`}${bound}`;
      const more = bad.length > 1 ? ` It is connected ${bad.length} times that way (${joinList(bad.slice(0, 3).map((u) => u.where))}).` : '';
      const tooMany = first.count > max;
      let edit = null;
      if (tooMany && counts.length === 1 && bad.every((u) => !u.binds && u.count === first.count) && uses.every((u) => u.count === first.count)) {
        edit = addParams(file, fn, first.params.names, first.count);
      }
      const names = first.params.names;
      ctx.report(rule, {
        s: fn.nameTok.s, e: fn.nameTok.e,
        message: `${backtick(fn.name)} takes ${takes}, but ${gives} (connected at ${first.where}). Godot does not run the function when the signal fires.${more}`,
        fix: edit
          ? { tier: 'review', note: `Give the function the signal's parameters: ${names.slice(fn.params.length, first.count).map(backtick).join(', ')}. A name starting with _ is one the body does not use.`, edits: [edit] }
          : { tier: 'manual', note: tooMany ? `Add the parameters ${joinList(names.map(backtick))} to the function, in that order.` : `The function needs ${plural(min, 'argument')} the signal does not pass: remove the parameter, or connect with .bind(value) to supply it.` },
        facts: { function: fn.name, signal: first.signal, signalArgs: first.count, takes: { min, max: max === Infinity ? null : max } },
      });
    }
    for (const l of lambdas) {
      const { min, max } = arity(l.lambda);
      if (l.count >= min && l.count <= max) continue;
      const ctx = scan.context(l.file);
      ctx.report(rule, {
        s: l.lambda.s, e: l.lambda.s + 'func'.length,
        message: `This lambda takes ${max === Infinity ? `at least ${min}` : min === max ? max : `${min} to ${max}`} argument${max === 1 ? '' : 's'}, but ${backtick(l.signal)} passes ${l.count}. Godot does not run it when the signal fires.`,
        fix: { tier: 'manual', note: `Give the lambda the parameters ${l.params.names.length ? joinList(l.params.names.map(backtick)) : 'the signal passes (none)'}.` },
        facts: { signal: l.signal, signalArgs: l.count },
      });
    }
  },
});
