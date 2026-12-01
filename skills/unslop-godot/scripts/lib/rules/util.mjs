// Helpers the rules share: reading calls and assignments, finding names in an
// expression, and the docs link for the project's Godot version.

import { forEachChild, walk } from '../gdscript/parser.mjs';
import { resolveResPath } from '../project/res-path.mjs';
import { pathText } from '../project/scene-tree.mjs';

/** `foo(...)` -> { name: 'foo', recv: null }, `a.b.foo(...)` -> { name: 'foo', recv: <a.b>, nameTok }. */
export function calleeOf(call) {
  const c = call.callee;
  if (c.type === 'Name') return { name: c.name, recv: null, nameTok: c.tok, node: c };
  if (c.type === 'Attr') return { name: c.name, recv: c.obj, nameTok: c.nameTok, node: c };
  return { name: null, recv: null, nameTok: null, node: c };
}

/** True when `pred` holds for `node` or anything under it. */
export function some(node, pred) {
  if (!node || typeof node !== 'object') return false;
  if (pred(node)) return true;
  let found = false;
  forEachChild(node, (c) => { if (!found && some(c, pred)) found = true; });
  return found;
}

export function mentionsName(node, ...names) {
  return some(node, (n) => n.type === 'Name' && names.includes(n.name));
}

/** The innermost enclosing function name, or null at class level. */
export function funcName(node) {
  return node._fn?.name ?? null;
}

export const PROCESS_FUNCS = new Set(['_process', '_physics_process']);

/** True when the node runs directly in the function body (not inside a lambda). */
export function inFunc(node, ...names) {
  return !!node._fn && !node._lambda && names.includes(node._fn.name);
}

export function isNumberLiteral(e) {
  if (!e) return false;
  if (e.type === 'Literal') return e.kind === 'int' || e.kind === 'float';
  if (e.type === 'Unary' && (e.op === '-' || e.op === '+')) return isNumberLiteral(e.arg);
  return false;
}

/** `Vector2(2, 0)`: a constructor call whose arguments are all number literals. */
export function isVectorLiteral(e) {
  return e?.type === 'Call' && e.callee.type === 'Name' && /^(Vector[234]i?)$/.test(e.callee.name) && e.args.length > 0 && e.args.every(isNumberLiteral);
}

/** The docs folder for a target: "4.3" for a facts target `{ minor, label }` or a version string, else "stable". */
function docsVersion(target) {
  const text = typeof target === 'string' ? target : target?.minor ?? target?.label ?? '';
  return /^\d+\.\d+/.exec(text)?.[0] ?? 'stable';
}

export function docsUrl(target, path) {
  return `https://docs.godotengine.org/en/${docsVersion(target)}/${path}`;
}

export function classDocsUrl(target, cls, anchor) {
  const base = `https://docs.godotengine.org/en/${docsVersion(target)}/classes/class_${cls.toLowerCase()}.html`;
  return anchor ? `${base}#${anchor}` : base;
}

export function backtick(s) {
  return `\`${s}\``;
}

/** "a", "a and b", "a, b and c" */
export function joinList(items, word = 'and') {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`;
}

/** Index of the first token that starts at or after `offset`. */
export function tokenIndexAt(ast, offset) {
  const toks = ast.tokens;
  let lo = 0;
  let hi = toks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (toks[mid].s < offset) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Tokens of one `(...)` group starting at the `(` token index; returns { close, args: token[][] }. */
export function tokenGroup(toks, openIdx) {
  let depth = 0;
  const args = [[]];
  for (let i = openIdx; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'op' && (t.v === '(' || t.v === '[' || t.v === '{')) {
      depth++;
      if (depth === 1) continue;
    } else if (t.t === 'op' && (t.v === ')' || t.v === ']' || t.v === '}')) {
      depth--;
      if (depth === 0) return { close: i, args: args.filter((a) => a.length) };
    } else if (t.t === 'op' && t.v === ',' && depth === 1) {
      args.push([]);
      continue;
    } else if (t.t === 'newline' || t.t === 'eof') {
      return null;
    }
    args[args.length - 1].push(t);
  }
  return null;
}

/** Where the script is attached, and where scripts built on it are attached. */
export function attachmentsOf(ctx, file) {
  const trees = ctx.project.trees;
  const out = [...trees.attachments(file.res)];
  for (const other of ctx.project.scripts.values()) {
    if (other === file) continue;
    if (ctx.resolver.chain(other.model).models.includes(file.model)) out.push(...trees.attachments(other.res));
  }
  return out;
}

/**
 * The copies of the script's node that really exist: the places in scenes that no other scene
 * instances (a scene put inside another one is judged where it ends up). Each is `{ scene, node, root }`,
 * `root` being the top of the tree the node is in. When every scene is put inside another one, all places.
 */
export function livePlacesOf(ctx, file) {
  return ctx.scan.memo(`live-places:${file.res}`, () => {
    const instanced = ctx.project.trees.instancedScenes();
    const places = attachmentsOf(ctx, file).map((a) => {
      let root = a.node;
      while (root.parent) root = root.parent;
      return { ...a, root };
    });
    const hosted = places.filter((p) => !instanced.has(p.root.sceneRes));
    return hosted.length ? hosted : places;
  });
}

/** One level of indentation in this file: a tab, or the spaces the file uses. */
export function indentUnit(file) {
  const { usesTabs, usesSpaces, char } = file.ast.indent;
  return usesTabs && !usesSpaces ? '\t' : char === ' ' ? '    ' : '\t';
}

/** A script under `tests/` or `spec/`, or named `test_*.gd`: code that checks the game and does not ship with it. */
export const isTestFile = (rel) => /(?:^|\/)(?:tests?|spec)\/|(?:^|\/)test_[^/]*$/.test(rel);

/** The line break this file uses. */
export const eolOf = (file) => (file.src.includes('\r\n') ? '\r\n' : '\n');

/** The range of whole lines `[s, e)` covers, when nothing but blanks and a comment shares them; otherwise null. */
export function ownLines(ctx, s, e) {
  const { file, ast } = ctx;
  const first = file.position(s).line;
  if (file.position(Math.max(s, e - 1)).line !== first) return null;
  const lineStart = ast.lineStarts[first - 1];
  const lineEnd = ast.lineStarts[first] ?? file.src.length;
  if (!/^[ \t]*$/.test(file.src.slice(lineStart, s))) return null;
  if (!/^[ \t]*(#.*)?\r?\n?$/.test(file.src.slice(e, lineEnd))) return null;
  return { s: lineStart, e: lineEnd };
}

/** The whitespace at the start of the line that holds `offset`. */
export function indentAt(file, offset) {
  return /^[ \t]*/.exec(file.lineText(file.position(offset).line))[0];
}

/** "$UI/Pause Menu", `menu` and `get_node("PauseMenu")` all squash to the name they stand for: lower case, letters and digits only. */
export function squash(text) {
  const quoted = /["']([^"']*)["']/.exec(text);
  let t = quoted ? quoted[1] : text;
  t = t.replace(/^[$%]/, '');
  t = t.slice(t.lastIndexOf('/') + 1);
  t = t.slice(t.lastIndexOf('.') + 1);
  return t.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

/**
 * The squashed names of the things other scripts act on: the receiver of `x.prop = ...` for
 * each of `assigns`, and of `x.method(...)` for each of `calls`. A rule uses it to leave a node
 * alone when some script manages that property by name, wherever the node came from.
 */
export function targetsOf(scan, { assigns = [], calls = [] }) {
  return scan.memo(`targets:${assigns.join(',')}:${calls.join(',')}`, () => {
    const out = new Set();
    const words = [...assigns, ...calls];
    for (const file of scan.project.scripts.values()) {
      if (file.thirdParty || !file.ast.tokens.some((t) => typeof t.v === 'string' && words.some((w) => t.v.includes(w)))) continue;
      const visit = (node) => {
        if (node.type === 'Assign' && node.target.type === 'Attr' && assigns.includes(node.target.name)) out.add(squash(file.src.slice(node.target.obj.s, node.target.obj.e)));
        else if (node.type === 'Call' && node.callee.type === 'Attr' && calls.includes(node.callee.name)) out.add(squash(file.src.slice(node.callee.obj.s, node.callee.obj.e)));
        forEachChild(node, visit);
      };
      for (const stmt of file.ast.body) visit(stmt);
    }
    return out;
  });
}

/**
 * A name for a new local variable in `fn`: the first of `bases` (then `base2`, `base3` ...) that
 * nothing in the function, its script, the scripts it builds on or the autoloads uses, and that no
 * other fix of this scan has taken in the same function.
 */
export function freshLocal(ctx, fn, bases) {
  const used = ctx.scan.memo('fresh-locals', () => new Map());
  if (!used.has(fn)) {
    const taken = new Set(ctx.resolver.chain(ctx.model).models.flatMap((m) => [...m.vars.keys(), ...m.consts.keys(), ...m.funcs.keys(), ...m.signals.keys()]));
    for (const name of ctx.project.autoloads.keys()) taken.add(name);
    for (const p of fn.params) taken.add(p.name);
    for (const stmt of fn.body) {
      walk(stmt, (n) => {
        if (n.type === 'Name' || n.type === 'VarDecl') taken.add(n.name);
        else if (n.type === 'For') taken.add(n.varName);
        return true;
      });
    }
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
 * The declaration of the local `name` that `node` sees, and where in the source it is in scope:
 * `{ decl, from, to }`. The nearest loop variable or earlier `var` of that name in an enclosing
 * block, else a parameter of the function; null when there is none.
 */
export function declarationFor(node, name) {
  let child = node;
  for (let parent = child._p; parent && parent.type !== 'Script'; child = parent, parent = parent._p) {
    if (parent.type === 'For' && parent.varName === name && parent.body.includes(child)) return { decl: parent, from: parent.body[0].s, to: parent.e };
    if (Array.isArray(parent.body) && parent.body.includes(child)) {
      let found = null;
      for (const sibling of parent.body) {
        if (sibling === child) break;
        if (sibling.type === 'VarDecl' && sibling.name === name) found = sibling;
      }
      if (found) return { decl: found, from: found.e, to: parent.e };
    }
    if (parent.type === 'FuncDecl') {
      const param = parent.params.find((p) => p.name === name);
      return param ? { decl: param, from: parent.s, to: parent.e } : null;
    }
  }
  return null;
}

/**
 * The node path an expression names, as `A/B` or `%A`: `$A/B`, `%A`, `get_node("A/B")`, or a
 * variable (a member or a local) that was set to one of those. Null when it names none.
 */
export function nodePathOf(ctx, e, depth = 0) {
  if (e.type === 'NodePath') return pathText(e.raw);
  if (e.type === 'Unique') return `%${e.name}`;
  if (e.type === 'Call' && e.args.length === 1 && e.args[0].type === 'Literal' && (e.args[0].kind === 'string' || e.args[0].kind === 'stringname')) {
    const c = e.callee;
    if ((c.type === 'Name' || (c.type === 'Attr' && c.obj.type === 'Self')) && (c.name === 'get_node' || c.name === 'get_node_or_null')) return e.args[0].value;
  }
  if (e.type === 'Name' && depth === 0) {
    const local = declarationFor(e, e.name);
    if (local) return local.decl.type === 'VarDecl' && local.decl.init ? nodePathOf(ctx, local.decl.init, 1) : null;
    const decl = ctx.model.vars.get(e.name);
    if (decl?.init) return nodePathOf(ctx, decl.init, 1);
  }
  return null;
}

/** The statement a node is part of: the node that sits directly in the body of a function, branch, case or loop. */
export function statementOf(node) {
  let n = node;
  while (n._p && !(Array.isArray(n._p.body) && n._p.body.includes(n))) n = n._p;
  return n;
}

/** The chain of nodes from `node` up to its function, node first. */
export function chainOf(node) {
  const out = [];
  for (let n = node; n; n = n._p) {
    out.push(n);
    if (n.type === 'FuncDecl') break;
  }
  return out;
}

/** True when the two nodes sit in different branches of one `if` or `match`, so one of them never follows the other. */
export function exclusive(a, b) {
  const up = chainOf(a);
  const down = chainOf(b);
  const other = new Set(down);
  const at = up.findIndex((n) => other.has(n));
  if (at <= 0) return false;
  const lca = up[at];
  if (lca.type !== 'If' && lca.type !== 'Match') return false;
  return up[at - 1] !== down[down.indexOf(lca) - 1];
}

/** True when something other than the declaration writes the variable `name`, so what it was set to may not be what it holds. */
function reassigned(ctx, name) {
  return ctx.nodes('Assign').some((a) => a.target.type === 'Name' && a.target.name === name);
}

/**
 * What a receiver is, as far as the script and the scenes say: `{ type, nodes }` for a node of a class that
 * `accept(className)` takes, else null. `nodes` are the scene nodes it stands for (empty when only its type
 * is known). It is known from
 *  - no receiver or `self`: the class the script extends, and the nodes the script is attached to;
 *  - an annotation (`var p: AudioStreamPlayer`, `x as RigidBody2D`);
 *  - a variable that was set once, from one of these;
 *  - a node path (`$Sound`, `get_node("A/B")`, `%Name`) that is such a node in every scene the script is in;
 *  - `Scene.instantiate()` of a scene of the project: the node at the top of it.
 */
export function receiverOf(ctx, recv, accept, depth = 0) {
  if (depth > 2) return null;
  if (!recv || recv.type === 'Self') {
    const chain = ctx.resolver.chain(ctx.model);
    if (!chain.complete || !chain.native || !accept(chain.native)) return null;
    return { type: chain.native, nodes: livePlacesOf(ctx, ctx.file).map((p) => p.node) };
  }
  let typed = null;
  const t = recv._t;
  if (t?.k === 'inst' && !t.weak) {
    let native = t.name;
    if (t.model) {
      const chain = ctx.resolver.chain(t.model);
      native = chain.complete ? chain.native : null;
    }
    if (native && accept(native)) typed = { type: native, nodes: [] };
  }
  const e = unwrap(recv);
  if (e.type === 'Name') {
    const local = declarationFor(e, e.name);
    const decl = local ? local.decl : ctx.model.vars.get(e.name);
    if (decl?.type !== 'VarDecl' || !decl.init || decl.isStatic || reassigned(ctx, e.name)) return typed;
    return receiverOf(ctx, decl.init, accept, depth + 1) ?? typed;
  }
  const path = nodePathOf(ctx, e);
  if (path !== null) {
    let type = null;
    const nodes = [];
    for (const place of livePlacesOf(ctx, ctx.file)) {
      const node = ctx.project.trees.resolve(place.node, path).node;
      if (!node?.type || !accept(node.type) || (type && node.type !== type)) return typed;
      type = node.type;
      nodes.push(node);
    }
    return type ? { type, nodes } : typed;
  }
  if (e.type === 'Call') {
    const c = calleeOf(e);
    if (c.name !== 'instantiate' || !c.recv) return typed;
    const res = loadedScene(ctx, c.recv);
    const root = res ? ctx.project.trees.tree(res).root : null;
    return root && !root.unknown && root.type && accept(root.type) ? { type: root.type, nodes: [root] } : typed;
  }
  return typed;
}

/** `x as Foo` is `x` for what a rule asks about its value. */
export function unwrap(e) {
  let x = e;
  while (x?.type === 'As') x = x.value;
  return x;
}

/**
 * The scene file an expression loads: `preload("res://a.tscn")`, `load(...)`, or a variable or
 * constant that was set from one. Null when it is not a scene of the project.
 */
export function loadedScene(fctx, e, depth = 0) {
  const x = unwrap(e);
  const { project, file } = fctx;
  const place = (text) => {
    const res = text.startsWith('uid://') ? project.assets.uidTarget(text) : resolveResPath(file.res, text);
    return res && project.scenes.get(res)?.isScene ? res : null;
  };
  if (x.type === 'Call') {
    const c = calleeOf(x);
    if ((c.name !== 'preload' && c.name !== 'load') || c.recv || x.args.length !== 1) return null;
    const a = unwrap(x.args[0]);
    if (a.type === 'Literal' && a.kind === 'string') return place(a.value);
    if (a.type === 'Name' && depth < 2) {
      const decl = fctx.model.consts.get(a.name) ?? fctx.model.vars.get(a.name);
      const init = unwrap(decl?.init);
      if (init?.type === 'Literal' && init.kind === 'string') return place(init.value);
    }
    return null;
  }
  if (x.type === 'Name' && depth < 2) {
    const local = declarationFor(x, x.name);
    const decl = local ? local.decl : fctx.model.consts.get(x.name) ?? fctx.model.vars.get(x.name);
    return decl?.type === 'VarDecl' && decl.init ? loadedScene(fctx, decl.init, depth + 1) : null;
  }
  return null;
}
