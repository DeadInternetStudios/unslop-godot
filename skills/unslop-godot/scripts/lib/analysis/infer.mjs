// Annotating a script with what its expressions are: for every name, member
// access and call it works out the type when that is certain and leaves it
// unknown when it is not. Rules read the annotations (`_t`, `_ref`, `_recv`,
// `_hit`); they never guess a type themselves.
//
// A type is one of
//   { k: 'inst',   name, model?, weak?, open? }   a value; `open` = may be a subclass, `weak` = inferred from an untyped var
//   { k: 'class',  name }                         a native class named as a value (Vector2.ZERO, Input.is_action_pressed)
//   { k: 'script', model }                        a script class named as a value (Player.new())
//   { k: 'enum',   name }                         an enum named as a value
//   null                                          unknown

import { VALUE_TYPES, PACKED_ELEMENT, UTILITY_RETURNS, binaryType } from './builtins.mjs';
import { forEachChild } from '../gdscript/parser.mjs';
import { resolveResPath } from '../project/res-path.mjs';

const inst = (name, extra) => ({ k: 'inst', name, ...extra });

/**
 * What an untyped `var x = <value>` is still taken to hold, as a hint (weak). The engine
 * treats such a variable as Variant, but when nothing else is ever assigned to it the
 * initializer is what it holds. Scenes matter most: `var scene = preload("a.tscn")` is the
 * Godot 3 habit that the `instance()` rename has to see through.
 */
function isTrustedInitializer(t, valueTypes) {
  return t?.k === 'inst' && (valueTypes.has(t.name) || t.name === 'PackedScene' || t.exact === true);
}

class Scope {
  constructor(parent = null) {
    this.vars = new Map();
    this.parent = parent;
  }

  lookup(name) {
    for (let s = this; s; s = s.parent) {
      const v = s.vars.get(name);
      if (v) return v;
    }
    return null;
  }

  define(name, entry) {
    this.vars.set(name, entry);
  }
}

/** `Node[]` in the class reference is `Array[Node]` in GDScript. */
export function normalizeTypeName(name) {
  if (!name) return null;
  if (name.endsWith('[]')) return `Array[${name.slice(0, -2)}]`;
  return name;
}

export function constantType(value, enumName) {
  if (enumName) return inst('int', { enum: enumName });
  if (value === undefined || value === null) return null;
  const v = String(value);
  const ctor = /^([A-Z][A-Za-z0-9]*)\(/.exec(v);
  if (ctor && VALUE_TYPES.has(ctor[1])) return inst(ctor[1]);
  if (/^-?\d+$/.test(v)) return inst('int');
  if (/^-?[\d.]+(e[+-]?\d+)?$/i.test(v) || v === 'inf' || v === '-inf' || v === 'nan') return inst('float');
  if (v === 'true' || v === 'false') return inst('bool');
  if (/^"/.test(v)) return inst('String');
  return null;
}

export class Annotator {
  constructor(file, resolver) {
    this.file = file;
    this.resolver = resolver;
    this.facts = resolver.facts;
    this.project = resolver.project;
    this.model = file.model;
    this._memberTypes = new Map();
    this._inProgress = new Set();
  }

  // ---- types from declarations ---------------------------------------------

  typeFromName(name, model = this.model) {
    name = normalizeTypeName(name);
    if (!name || name === 'Variant' || name === 'void') return null;
    const arr = /^Array\[(.+)\]$/.exec(name);
    if (arr) return inst(name, { elem: this.typeFromName(arr[1], model) });
    if (VALUE_TYPES.has(name)) return inst(name);
    if (this.facts.hasClass(name)) {
      const open = !this.resolver.isValueType(name) && !this.resolver.singletons().has(name);
      return inst(name, open ? { open: true } : undefined);
    }
    const scriptClass = this.resolver.findClassModel(name.split('.')[0], model);
    if (scriptClass) {
      let target = scriptClass;
      for (const part of name.split('.').slice(1)) target = target?.inner.get(part) ?? null;
      if (target) return inst(target.name ?? name, { model: target, open: true });
    }
    if (name.includes('.')) {
      const [cls, en] = name.split('.');
      if (this.facts.hasClass(cls)) return inst('int', { enum: name, enumName: en });
    }
    return null;
  }

  typeFromRef(ref, model = this.model) {
    if (!ref) return null;
    const args = ref.args ?? [];
    if (ref.name === 'Array' && args.length === 1) {
      const elem = this.typeFromRef(args[0], model);
      return elem ? inst(`Array[${elem.name}]`, { elem }) : inst('Array');
    }
    // `Dictionary[String, int]` (4.4+) hands back typed values; a plain Dictionary does not.
    if (ref.name === 'Dictionary') return inst('Dictionary', args.length ? { typed: true } : undefined);
    return this.typeFromName(ref.name, model);
  }

  /** The type of a script member as a value, from its declaration. */
  memberType(hit) {
    const node = hit.node;
    if (!node) return null;
    if (this._memberTypes.has(node)) return this._memberTypes.get(node);
    if (this._inProgress.has(node)) return null;
    this._inProgress.add(node);
    let t = null;
    const owner = hit.owner ?? this.model;
    switch (hit.kind) {
      case 'var':
      case 'const': {
        if (node.typeRef) t = this.typeFromRef(node.typeRef, owner);
        else if ((node.inferred || node.isConst) && node.init) t = this.constType(node.init, owner);
        else if (hit.kind === 'var' && node.init && hit.source === 'script') {
          const guess = this.constType(node.init, owner);
          if (isTrustedInitializer(guess, VALUE_TYPES) && (guess.name === 'PackedScene' || guess.exact) && !this.assignedMembers().has(node.name)) t = { ...guess, weak: true };
        }
        break;
      }
      case 'signal': t = inst('Signal'); break;
      case 'func': t = inst('Callable'); break;
      case 'enumValue': t = inst('int', { enumDecl: hit.node.enumDecl?.name }); break;
      case 'enum': t = { k: 'enum', name: node.name }; break;
      case 'class': t = { k: 'script', model: hit.model }; break;
      default: break;
    }
    this._inProgress.delete(node);
    this._memberTypes.set(node, t);
    return t;
  }

  /** Type of a constant initializer: literals, constructors, preload. No scopes needed. */
  constType(expr, model) {
    const scope = new Scope();
    const saved = this.model;
    this.model = model;
    try { return this.typeOf(expr, scope, { quiet: true }); } finally { this.model = saved; }
  }

  // ---- the walk ---------------------------------------------------------------

  run() {
    this.annotateBody(this.model, this.file.ast.body, null);
    return this;
  }

  annotateBody(model, body, outer) {
    const saved = this.model;
    this.model = model;
    for (const stmt of body) this.statement(stmt, null, model);
    this.model = saved;
  }

  statement(stmt, scope, model) {
    switch (stmt.type) {
      case 'ClassDecl': {
        const inner = model.inner.get(stmt.name);
        if (inner) this.annotateBody(inner, stmt.body, model);
        return;
      }
      case 'FuncDecl': this.func(stmt); return;
      case 'VarDecl': {
        if (stmt.init) {
          const t = this.typeOf(stmt.init, scope ?? new Scope());
          if (scope) this.declareLocal(stmt, t, scope);
        } else if (scope) this.declareLocal(stmt, null, scope);
        for (const acc of stmt.accessors ?? []) this.accessor(acc, stmt);
        return;
      }
      case 'EnumDecl':
        for (const v of stmt.values) if (v.value) this.typeOf(v.value, scope ?? new Scope());
        return;
      case 'Unparsed': return;
      default:
        if (scope) this.localStatement(stmt, scope);
    }
  }

  accessor(acc, decl) {
    const scope = new Scope();
    const type = decl.typeRef ? this.typeFromRef(decl.typeRef) : null;
    for (const p of acc.params) scope.define(p.name, { kind: 'param', type, node: p });
    if (acc.kind === 'set' && acc.params.length === 0) scope.define('value', { kind: 'param', type, node: acc });
    this.block(acc.body, scope);
  }

  func(fn) {
    const scope = new Scope();
    scope.fn = fn;
    for (const p of fn.params) {
      let t = null;
      if (p.typeRef) t = this.typeFromRef(p.typeRef);
      else if (p.inferred && p.default) t = this.typeOf(p.default, scope);
      else if (p.default) this.typeOf(p.default, scope);
      scope.define(p.name, { kind: 'param', type: t, node: p });
    }
    fn._ret = fn.ret ? this.typeFromRef(fn.ret) : null;
    this.reassigned = this.collectAssigned(fn.body);
    this.block(fn.body, scope);
  }

  /** Member names assigned anywhere in this file (`x = 1`, `x += 1`, `self.x = 1`), cached. */
  assignedMembers() {
    if (this._assigned) return this._assigned;
    const names = new Set();
    const visit = (node) => {
      if (node.type === 'Assign') {
        const t = node.target;
        if (t?.type === 'Name') names.add(t.name);
        else if (t?.type === 'Attr' && t.obj?.type === 'Self') names.add(t.name);
      }
      forEachChild(node, visit);
    };
    for (const stmt of this.file.ast.body) visit(stmt);
    this._assigned = names;
    return names;
  }

  /** Names assigned after their declaration anywhere in a body: their initializer type cannot be trusted. */
  collectAssigned(body) {
    const names = new Set();
    const visit = (node) => {
      if (node.type === 'Assign' && node.target?.type === 'Name') names.add(node.target.name);
      forEachChild(node, visit);
    };
    for (const s of body) visit(s);
    return names;
  }

  block(body, scope) {
    const inner = new Scope(scope);
    inner.fn = scope.fn;
    for (const stmt of body) this.localStatement(stmt, inner);
  }

  declareLocal(decl, initType, scope) {
    let t = null;
    if (decl.typeRef) t = this.typeFromRef(decl.typeRef);
    else if (decl.inferred) t = initType && !initType.weak ? { ...initType } : initType;
    else if (initType && decl.init && !this.reassigned?.has(decl.name) && isTrustedInitializer(initType, VALUE_TYPES)) {
      t = { ...initType, weak: true }; // `var v = Vector2()`: the engine treats it as Variant, so only a hint
    }
    if (t && t.k !== 'inst') t = null;
    decl._t = t;
    scope.define(decl.name, { kind: decl.isConst ? 'const' : 'local', type: t, node: decl });
  }

  localStatement(stmt, scope) {
    switch (stmt.type) {
      case 'VarDecl': {
        const t = stmt.init ? this.typeOf(stmt.init, scope) : null;
        this.declareLocal(stmt, t, scope);
        return;
      }
      case 'ExprStmt': this.typeOf(stmt.expr, scope); return;
      case 'Assign': {
        this.typeOf(stmt.target, scope);
        this.typeOf(stmt.value, scope);
        return;
      }
      case 'Return': if (stmt.value) this.typeOf(stmt.value, scope); return;
      case 'If':
        for (const br of stmt.branches) {
          if (br.cond) this.typeOf(br.cond, scope);
          this.block(br.body, scope);
        }
        return;
      case 'While': this.typeOf(stmt.cond, scope); this.block(stmt.body, scope); return;
      case 'For': {
        const iterType = this.typeOf(stmt.iter, scope);
        const inner = new Scope(scope);
        inner.fn = scope.fn;
        let t = null;
        if (stmt.varType) t = this.typeFromRef(stmt.varType);
        else if (iterType?.k === 'inst') {
          if (iterType.elem) t = iterType.elem;
          else if (iterType.name === 'int' || stmt.iter.type === 'Call' && stmt.iter.callee.type === 'Name' && stmt.iter.callee.name === 'range') t = inst('int');
          else if (PACKED_ELEMENT[iterType.name]) t = inst(PACKED_ELEMENT[iterType.name]);
          else if (iterType.name === 'String') t = inst('String');
        } else if (stmt.iter.type === 'Call' && stmt.iter.callee.type === 'Name' && stmt.iter.callee.name === 'range') t = inst('int');
        // Over a container whose type Godot knows, the loop variable has the element type
        // (`for n in get_children()` is a Node: `n.health` is a Variant). Rules that only
        // trust receivers whose type is certain still stay away from it (`weak`); the Variant
        // analysis reads `iterElem`, which says the element type came from a known container.
        if (t && !stmt.varType) t = { ...t, weak: true, iterElem: iterType?.weak ? undefined : true };
        inner.define(stmt.varName, { kind: 'for', type: t, node: stmt });
        for (const s of stmt.body) this.localStatement(s, inner);
        return;
      }
      case 'Match': {
        this.typeOf(stmt.subject, scope);
        for (const c of stmt.cases) {
          if (c.type === 'Unparsed') continue;
          const inner = new Scope(scope);
          inner.fn = scope.fn;
          for (const p of c.patterns) {
            if (p.type === 'PatternBind') inner.define(p.name, { kind: 'match', type: null, node: p });
            else this.typeOf(p, inner, { quiet: true, pattern: true });
          }
          if (c.guard) this.typeOf(c.guard, inner);
          for (const s of c.body) this.localStatement(s, inner);
        }
        return;
      }
      case 'FuncDecl': this.func(stmt); return;
      case 'Unparsed': {
        // A line that did not parse can still have declared a name that the lines after it use.
        const d = stmt.declares;
        if (d && (d.kind === 'var' || d.kind === 'const')) {
          scope.define(d.name, { kind: d.kind === 'const' ? 'const' : 'local', type: null, node: stmt });
        }
        let inner = scope;
        if (stmt.children.length) {
          // Its block can use a loop variable or a pattern binding from the broken header.
          inner = new Scope(scope);
          inner.fn = scope.fn;
          const toks = stmt.tokens;
          for (let i = 0; i < toks.length - 1; i++) {
            if (toks[i + 1].t !== 'ident') continue;
            if (toks[i].v === 'for') inner.define(toks[i + 1].v, { kind: 'for', type: null, node: stmt });
            else if (toks[i].v === 'var') inner.define(toks[i + 1].v, { kind: 'match', type: null, node: stmt });
          }
        }
        for (const s of stmt.children) this.localStatement(s, inner);
        return;
      }
      default: // Pass, Break, Continue, Breakpoint, AnnotationStmt, nested decls
        if (stmt.type === 'ClassDecl' || stmt.type === 'SignalDecl' || stmt.type === 'EnumDecl') return;
    }
  }

  // ---- expressions ------------------------------------------------------------

  typeOf(node, scope, opts) {
    if (!node) return null;
    const t = this.expr(node, scope, opts ?? {});
    node._t = t ?? null;
    return t ?? null;
  }

  expr(node, scope, opts) {
    switch (node.type) {
      case 'Literal':
        switch (node.kind) {
          case 'int': return inst('int');
          case 'float': return inst('float');
          case 'string': return inst('String');
          case 'stringname': return inst('StringName');
          case 'nodepath': return inst('NodePath');
          case 'bool': return inst('bool');
          default: return null;
        }
      case 'NodePath': case 'Unique': return inst('Node', { open: true, weak: true, fromPath: true });
      case 'Self': return inst(this.model.name ?? this.model.className ?? 'self', { model: this.model, self: true });
      case 'Super': return null;
      case 'Name': return this.name(node, scope, opts);
      case 'Attr': return this.attr(node, scope, opts);
      case 'Call': return this.call(node, scope, opts);
      case 'Index': {
        const obj = this.typeOf(node.obj, scope, opts);
        this.typeOf(node.index, scope, opts);
        if (obj?.k === 'inst') {
          if (obj.elem) return { ...obj.elem, weak: obj.weak };
          if (PACKED_ELEMENT[obj.name]) return inst(PACKED_ELEMENT[obj.name]);
          if (obj.name === 'String') return inst('String');
          if (/^Vector[234]i?$/.test(obj.name)) return inst(obj.name.endsWith('i') ? 'int' : 'float');
        }
        return null;
      }
      case 'Unary': {
        const a = this.typeOf(node.arg, scope, opts);
        if (node.op === 'not') return inst('bool');
        return a?.k === 'inst' ? a : null;
      }
      case 'Binary': {
        const l = this.typeOf(node.left, scope, opts);
        const r = this.typeOf(node.right, scope, opts);
        const res = binaryType(node.op, l?.k === 'inst' ? l.name : null, r?.k === 'inst' ? r.name : null);
        return res ? inst(res, l?.weak || r?.weak ? { weak: true } : undefined) : null;
      }
      case 'Is': this.typeOf(node.value, scope, opts); return inst('bool');
      case 'As': {
        this.typeOf(node.value, scope, opts);
        return this.typeFromRef(node.typeRef);
      }
      case 'Ternary': {
        this.typeOf(node.cond, scope, opts);
        const a = this.typeOf(node.then, scope, opts);
        const b = this.typeOf(node.else, scope, opts);
        return a?.k === 'inst' && b?.k === 'inst' && a.name === b.name ? a : null;
      }
      case 'Await': this.typeOf(node.arg, scope, opts); return null;
      case 'ArrayLit': {
        for (const it of node.items) if (it.type !== 'Rest') this.typeOf(it, scope, opts);
        return inst('Array');
      }
      case 'DictLit': {
        for (const p of node.pairs) {
          if (p.type === 'Rest') continue;
          if (!p.lua) this.typeOf(p.key, scope, opts);
          this.typeOf(p.value, scope, opts);
        }
        return inst('Dictionary');
      }
      case 'Lambda': {
        const inner = new Scope(scope);
        inner.fn = null;
        inner.lambda = true;
        for (const p of node.params) {
          const t = p.typeRef ? this.typeFromRef(p.typeRef) : null;
          inner.define(p.name, { kind: 'param', type: t, node: p });
          if (p.default) this.typeOf(p.default, scope, opts);
        }
        const savedAssigned = this.reassigned;
        for (const s of node.body) this.localStatement(s, inner);
        this.reassigned = savedAssigned;
        return inst('Callable');
      }
      case 'Rest': case 'Pair': case 'PatternBind': return null;
      default: return null;
    }
  }

  // A bare name: local, script member, native base member, class, autoload, global.
  name(node, scope, opts) {
    const n = node.name;
    const local = scope?.lookup(n);
    if (local) {
      node._ref = { kind: local.kind, decl: local.node };
      return local.type;
    }
    const m = this.resolver.lookupMember(this.model, n);
    if (m.kind) {
      node._ref = { kind: 'member', hit: m };
      return this.hitType(m, this.model);
    }
    if (n === 'new') { node._ref = { kind: 'constructor' }; return inst('Callable'); } // new() inside a script builds one of itself
    for (let outer = this.model.parent; outer; outer = outer.parent) {
      const o = outer.own(n);
      if (o) { node._ref = { kind: 'member', hit: { ...o, source: 'script', complete: true } }; return this.memberType(o); }
    }
    node._ref = { kind: 'unknown', incomplete: !m.complete };
    const auto = this.project.autoloads.get(n);
    if (auto) {
      node._ref = { kind: 'autoload', auto };
      if (auto.script) return inst(auto.script.model.className ?? n, { model: auto.script.model, autoload: true });
      return inst('Node', { open: true, autoload: true, guessed: true });
    }
    const sc = this.project.classNames.get(n);
    if (sc) { node._ref = { kind: 'class', model: sc.model }; return { k: 'script', model: sc.model }; }
    const nativeBase = this.resolver.chain(this.model).native;
    const enumOwner = nativeBase ? this.facts.enumOwner(nativeBase, n) : null;
    if (enumOwner) { node._ref = { kind: 'enum', owner: enumOwner }; return { k: 'enum', name: `${enumOwner}.${n}` }; }
    const singleton = this.resolver.singletons().get(n);
    if (singleton) { node._ref = { kind: 'singleton', cls: singleton }; return inst(singleton); }
    if (this.facts.hasClass(n)) { node._ref = { kind: 'class', cls: n }; return { k: 'class', name: n }; }
    const g = this.facts.resolveGlobal(n);
    if (g) {
      node._ref = { kind: 'global', hit: g };
      if (g.kind === 'method') return inst('Callable', { global: true });
      if (g.kind === 'constant') return constantType(g.value, g.enumName);
      if (g.kind === 'enum') return { k: 'enum', name: n };
      return null;
    }
    if (this.facts.classes[n]) node._ref = { kind: 'class-other-version', cls: n };
    return null;
  }

  /** Type of a resolved member (script or engine) used as a value. */
  hitType(hit, model) {
    if (hit.source === 'script') return this.memberType(hit);
    switch (hit.kind) {
      case 'property': {
        const t = this.typeFromName(hit.type, model);
        if (t && hit.enumName) return inst('int', { enum: hit.enumName });
        return t;
      }
      case 'signal': return inst('Signal');
      case 'method': return inst('Callable');
      case 'constant': return constantType(hit.value, hit.enumName);
      default: return null;
    }
  }

  attr(node, scope, opts) {
    return this.attrOn(node, this.typeOf(node.obj, scope, opts));
  }

  /** Resolve `node.name` on an already-typed receiver. */
  attrOn(node, recv) {
    node._recv = recv;
    if (!recv) return null;
    const name = node.name;
    if (name === 'new' && (recv.k === 'class' || recv.k === 'script')) {
      node._hit = { kind: 'method', source: 'native', name: 'new', owner: recv.k === 'class' ? recv.name : 'Object', synthetic: true };
      return inst('Callable');
    }
    if (recv.k === 'class') {
      const hit = this.facts.resolve(recv.name, name);
      if (!hit && this.facts.hasEnum(recv.name, name)) {
        node._hit = { kind: 'enum', source: 'native', owner: recv.name };
        return { k: 'enum', name: `${recv.name}.${name}` };
      }
      node._hit = hit ? { ...hit, source: 'native' } : { kind: null, source: null, cls: recv.name };
      if (!hit) return null;
      if (hit.kind === 'constant') return constantType(hit.value, hit.enumName);
      if (hit.kind === 'method') return inst('Callable');
      return this.hitType({ ...hit, source: 'native' }, this.model);
    }
    if (recv.k === 'enum') {
      node._hit = { kind: 'enumValue', source: 'script' };
      return inst('int');
    }
    if (recv.k === 'script') {
      const hit = this.resolver.lookupMember(recv.model, name);
      node._hit = hit;
      if (!hit.kind) return null;
      return this.hitType(hit, recv.model);
    }
    if (recv.k === 'inst') {
      if (recv.model) {
        const hit = this.resolver.lookupMember(recv.model, name);
        node._hit = hit;
        if (!hit.kind) return null;
        return this.hitType(hit, recv.model);
      }
      if (this.facts.hasClass(recv.name) || recv.name.startsWith('Array[')) {
        const base = recv.name.startsWith('Array[') ? 'Array' : recv.name;
        const hit = this.facts.resolve(base, name);
        node._hit = hit ? { ...hit, source: 'native' } : { kind: null, source: null, cls: base };
        if (!hit) return null;
        return this.hitType({ ...hit, source: 'native' }, this.model);
      }
    }
    return null;
  }

  call(node, scope, opts) {
    const callee = node.callee;
    for (const a of node.args) this.typeOf(a, scope, opts);

    if (callee.type === 'Name') {
      const t = this.typeOf(callee, scope, opts);
      const ref = callee._ref;
      node._call = ref;
      if (!ref && (callee.name === 'preload' || callee.name === 'load')) return this.loadResult(callee.name, node.args[0]);
      if (!ref) return null;
      if (ref.kind === 'constructor') return inst(this.model.className ?? this.model.name ?? 'Object', { model: this.model });
      if (ref.kind === 'global') {
        const g = ref.hit;
        if (g.kind !== 'method') return null;
        if (callee.name === 'preload' || callee.name === 'load') return this.loadResult(callee.name, node.args[0]);
        if (callee.name in UTILITY_RETURNS && UTILITY_RETURNS[callee.name]) return inst(UTILITY_RETURNS[callee.name]);
        return this.typeFromName(g.returns, this.model);
      }
      if (ref.kind === 'class' && ref.cls && VALUE_TYPES.has(ref.cls)) return inst(ref.cls); // Vector2(1, 2)
      if (ref.kind === 'member') {
        const hit = ref.hit;
        if (hit.kind === 'func' && hit.source === 'script') return hit.node._ret ?? (hit.node.ret ? this.typeFromRef(hit.node.ret, hit.owner) : null);
        if (hit.source === 'native' && hit.kind === 'method') return this.methodReturn(hit, null);
      }
      if (callee.name === 'preload' || callee.name === 'load') return this.loadResult(callee.name, node.args[0]);
      return t?.k === 'inst' && t.name === 'Callable' ? null : null;
    }

    if (callee.type === 'Attr') {
      const recv = this.typeOf(callee.obj, scope, opts);
      const attrType = this.attrOn(callee, recv);
      callee._t = attrType;
      node._call = { kind: 'attr', hit: callee._hit, recv };
      const hit = callee._hit;
      if (callee.name === 'new' && recv && (recv.k === 'script' || recv.k === 'class')) {
        if (recv.k === 'script') return inst(recv.model.name ?? recv.model.className ?? 'Object', { model: recv.model });
        const made = this.typeFromName(recv.name, this.model);
        return made ? { ...made, exact: true } : made; // `Label.new()` is a Label and nothing else
      }
      if (!recv || !hit?.kind) return null;
      if (hit.source === 'script') {
        if (hit.kind === 'func') return hit.node._ret ?? (hit.node.ret ? this.typeFromRef(hit.node.ret, hit.owner) : null);
        return null;
      }
      if (hit.kind === 'method') return this.methodReturn(hit, recv);
      return null;
    }

    this.typeOf(callee, scope, opts);
    return null;
  }

  /** `res://a/b.gd`, or a path relative to the script that names it. */
  resolveResPath(p) {
    return resolveResPath(this.model.path, p);
  }

  /**
   * What the file at a literal path turns out to be. `preload()` is checked when the script
   * compiles and has exactly that type; `load()` only promises a Resource, so the scene's or
   * script's own members are not visible through it (`viaLoad`, measured on 4.2.2 and 4.7.2:
   * `load("a.tscn").instantiate()` is a Variant, `preload("a.tscn").instantiate()` is a Node).
   */
  loadResult(fn, arg) {
    const t = this.loadType(arg);
    return fn === 'load' && t ? { ...t, viaLoad: true } : t;
  }

  loadType(arg) {
    if (arg?.type === 'Literal' && arg.kind === 'string') {
      const p = arg.value ?? '';
      if (/\.(tscn|scn)$/.test(p)) return inst('PackedScene');
      if (/\.gd$/.test(p)) {
        const target = this.resolveResPath(p);
        const script = target ? this.project.scripts.get(target) : null;
        // `preload("x.gd")` is the script itself: its constants, enums and `new()` are reachable.
        return script ? { k: 'script', model: script.model } : inst('GDScript', { open: true });
      }
      if (/\.(png|jpg|jpeg|webp|svg)$/.test(p)) return inst('Texture2D', { open: true, guessed: true });
      if (/\.(ogg|wav|mp3)$/.test(p)) return inst('AudioStream', { open: true, guessed: true });
    }
    return inst('Resource', { open: true });
  }

  methodReturn(hit, recv) {
    const ret = normalizeTypeName(hit.returns);
    if (!ret || ret === 'void' || ret === 'Variant') {
      // A typed array hands back its element type.
      if (recv?.elem && ['front', 'back', 'pop_front', 'pop_back', 'pop_at', 'pick_random', 'get', 'min', 'max'].includes(hit.name ?? '')) return recv.elem;
      return null;
    }
    return this.typeFromName(ret, this.model);
  }
}

export function annotateFile(file, resolver) {
  if (file._annotated) return file;
  new Annotator(file, resolver).run();
  file._annotated = true;
  return file;
}
