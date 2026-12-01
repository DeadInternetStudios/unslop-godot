// Which expressions Godot types as Variant, when that is certain.
//
// `var x := <expr>` takes the type of <expr>, and Godot refuses it when there is
// none to take. What counts as "none" was measured on 4.2.2 and 4.7.2 (the two
// agree; see docs/phase0.md section 3c), and it is wider than most people expect:
//
//   * anything declared without a type: `var s = 1`, a parameter `p`, a loop
//     variable over an untyped Array or Dictionary
//   * a read from an untyped Array or Dictionary: `d["hp"]`, `a[0]`, `d.hp`
//   * a function without `->`, and engine functions that return Variant
//     (`clamp`, `max`, `lerp`, `abs`, `get`, `get_meta`, `Callable.call`, `pop_back` ...)
//   * a property or method that the object's class does not have: Godot lets the
//     access through (the object may be a subclass at run time) and types it Variant,
//     so `$Label.text` is a Variant, because `$Label` is a Node
//   * an operator with a Variant operand, except `and`/`or` (always bool); `%` too, unless
//     its left side is a String (`"a %s" % v` is a String from 4.7 on and a Variant before)
//   * a call on a Variant that has no class hint: a parameter, a variable that `:=` failed
//     on (when nothing was behind the value, see below), the result of another Variant
//     expression (`p.ws.get_ready_state()`)
//   * a call on an untyped variable whose initializer gave it a class hint, when that class
//     has no such method (`var n = $Enemy` then `n.take_damage(1)`)
//   * `load()`: it promises a Resource, so `load("a.tscn").instantiate()` is a Variant
//     (`preload()` keeps the exact type)
//   * `null` itself, and a constant container read with a key that varies
//
// A variable whose `:=` is refused is not always a Variant afterwards. When the value had a class
// behind it (`var n = Node.new()` then `var a := n`, or a call to a function without `->` that
// returns a node) Godot reports the error and types the variable with that class anyway: `a.name`
// is a StringName, `var z := a` is accepted. When nothing was behind it (a parameter, `d["k"]`,
// `clamp(...)`, `null`) the variable is a Variant and every line that builds on it is refused too.
// Measured on 4.2.2 and 4.7.2, docs/phase0.md section 3c.
//
// This module answers only "certainly Variant". Everything it is not sure about is
// null, so a rule built on it stays quiet instead of guessing.

import { walk } from '../gdscript/parser.mjs';

const tick = (s) => `\`${s}\``;

const isUntyped = (decl) => !!decl && (decl.type === 'VarDecl' || decl.type === 'Param') && !decl.typeRef && !decl.inferred && !decl.isConst;
const isAnnotatedVariant = (decl) => !!decl && decl.typeRef?.name === 'Variant' && !decl.typeRef.args?.length;

/** `maybeClass`: Godot may know a class for this Variant (a function without `->` whose `return` statements agree on one). */
const leaf = (node, because, confidence = 'high', maybeClass = false) => (maybeClass ? { node, because, confidence, maybeClass } : { node, because, confidence });
const lower = (r, confidence) => (r && confidence === 'medium' ? { ...r, confidence: 'medium' } : r);

/** The numbers and vectors `%` computes a remainder of. */
const NUMBERS = new Set(['int', 'float', 'Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Vector4', 'Vector4i']);

/** A receiver's confidence: a loop variable over a known container is as sure as a typed one. */
const sureOf = (recv) => (recv.fromPath || (recv.weak && !recv.iterElem) ? 'medium' : 'high');

/** Value types whose two different names make a `a if c else b` a Variant. */
const PLAIN_VALUES = new Set(['bool', 'int', 'float', 'String', 'StringName', 'NodePath', 'Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Color']);

export class Variants {
  constructor(ctx) {
    this.ctx = ctx;
    this.facts = ctx.facts;
    this.resolver = ctx.resolver;
    this.open = new Set(); // declarations being resolved, so `var a := b` and `var b := a` cannot loop
  }

  /** `{ node, because, confidence }` when `e` is certainly a Variant, else null. */
  of(e) {
    if (!e) return null;
    switch (e.type) {
      case 'Name': return this.name(e);
      case 'Attr': return this.attr(e);
      case 'Call': return this.call(e);
      case 'Index': return this.index(e);
      case 'Unary': return ['-', '+', '~', 'not', '!'].includes(e.op) ? this.of(e.arg) : null;
      case 'Binary': return this.binary(e);
      case 'Ternary': return this.ternary(e);
      case 'Await': return e.arg?._t?.k === 'inst' && e.arg._t.name === 'Signal' ? leaf(e, 'waits for a signal, and what a signal hands back is a Variant') : null;
      default: return null;
    }
  }

  /** The right-hand side of `:=`: `null` has no type to copy either. */
  initializer(e) {
    if (e?.type === 'Literal' && e.kind === 'null') return leaf(e, 'has no type to copy');
    return this.of(e);
  }

  // ---- names ------------------------------------------------------------------

  name(e) {
    const ref = e._ref;
    if (!ref) return null;
    switch (ref.kind) {
      case 'local':
      case 'param':
        return this.declared(e, ref.decl);
      case 'member': {
        const hit = ref.hit;
        if (hit?.source === 'script' && hit.kind === 'var') return this.declared(e, hit.node);
        if (hit?.source === 'native' && hit.kind === 'property' && hit.type === 'Variant') return leaf(e, `is a Variant property of ${tick(hit.owner)}`);
        return null;
      }
      case 'for': return this.loopVariable(e, ref.decl);
      default: return null;
    }
  }

  declared(e, decl) {
    if (isUntyped(decl)) return leaf(e, decl.type === 'Param' ? 'is a parameter without a type, so it is a Variant' : 'is declared without a type, so it is a Variant');
    if (isAnnotatedVariant(decl)) return leaf(e, 'is declared as `Variant`');
    // `var a := <Variant>` is refused. When nothing was behind the value, `a` stays a Variant and
    // every line that builds on it is refused too. When a class was behind it, `a` has that class.
    if (decl?.type === 'VarDecl' && decl.inferred && !decl.isConst && decl.init && !this.open.has(decl)) {
      this.open.add(decl);
      const inner = this.initializer(decl.init);
      const bare = inner && this.noClass(decl.init);
      this.open.delete(decl);
      if (bare) return leaf(e, 'was declared with `:=` from a Variant value, so it is a Variant too', inner.confidence);
    }
    return null;
  }

  /**
   * Is `e` a Variant with no class behind it, so that a variable declared from it with `:=`
   * stays a Variant? Only what was measured counts; when unsure the answer is no, and the
   * lines below that variable are left alone.
   */
  noClass(e) {
    switch (e?.type) {
      case 'Literal': return e.kind === 'null';
      case 'Name': return this.hintless(e);
      case 'Index':
      case 'Binary':
      case 'Unary':
      case 'Attr':
      case 'Call': {
        const r = this.of(e);
        return !!r && !r.maybeClass;
      }
      default: return false;
    }
  }

  loopVariable(e, loop) {
    if (loop?.type !== 'For' || loop.varType) return null;
    const iter = loop.iter;
    if (iter.type === 'Call' && iter.callee.type === 'Name' && iter.callee.name === 'range') return null;
    const t = iter._t;
    if (t?.k === 'inst') {
      if (t.name === 'Array' && !t.elem) return leaf(e, 'is the loop variable over an untyped Array, so it is a Variant');
      if (t.name === 'Dictionary' && !t.typed) return leaf(e, 'is the loop variable over an untyped Dictionary, so it is a Variant');
      return null;
    }
    return this.of(iter) ? leaf(e, 'is a loop variable over a Variant, so it is a Variant') : null;
  }

  // ---- member access and calls -------------------------------------------------

  /**
   * A receiver for which Godot lets an unknown member through and types the access Variant:
   * any object (native or script class) whose class chain is fully known.
   */
  looseReceiver(recv, hit, isCall) {
    if (recv?.k !== 'inst') return false;
    if (recv.weak && !recv.fromPath && !recv.iterElem) return false;
    if (recv.model) return hit?.complete === true && !!hit.native;
    if (!this.facts.hasClass(recv.name)) return false;
    if (this.resolver.isValueType(recv.name)) return recv.name === 'Dictionary' && !recv.typed && !isCall;
    return true;
  }

  attr(e) {
    const inner = this.of(e.obj);
    if (inner) return inner; // whatever is read from a Variant is a Variant
    const hit = e._hit;
    const recv = e._recv;
    const loaded = this.throughLoad(e, e.name, recv, false);
    if (loaded) return loaded;
    if (!hit || !recv) return null;
    if (hit.source === 'script') {
      if (hit.kind === 'var') return isUntyped(hit.node) || isAnnotatedVariant(hit.node) ? leaf(e, 'is declared without a type in its script, so it is a Variant', 'high', isUntyped(hit.node)) : null;
      return null;
    }
    if (hit.kind) return hit.source === 'native' && hit.kind === 'property' && hit.type === 'Variant' ? leaf(e, `is a Variant property of ${tick(hit.owner)}`) : null;
    if (!this.looseReceiver(recv, hit, false)) return null;
    const cls = recv.model ? (recv.model.name ?? recv.model.className ?? hit.native) : recv.name;
    return leaf(e, `is not a property of ${tick(cls)}, so Godot cannot know its type`, sureOf(recv));
  }

  /**
   * `load()` promises a Resource whatever the file is, so a member that Resource does not have
   * (`instantiate`, `new`, a script's own variables) is unknown to Godot: a Variant.
   * `node` is the expression to blame; `call` says whether it is a method call.
   */
  throughLoad(node, name, recv, call) {
    if (!recv?.viaLoad || this.facts.resolve('Resource', name)) return null;
    const note = '(`load()` promises only a Resource; `preload()` keeps the exact type)';
    return leaf(node, call
      ? `calls a method that \`Resource\` does not have ${note}, so Godot cannot know what it returns`
      : `is not a property of \`Resource\` ${note}, so Godot cannot know its type`);
  }

  /** An untyped name that cannot carry a type hint from its initializer (a parameter, a variable declared bare). */
  bareVariant(obj) {
    const ref = obj?._ref;
    if (obj?.type !== 'Name' || !ref) return false;
    if (ref.kind === 'param') return ref.decl?.type === 'Param' && isUntyped(ref.decl) && !ref.decl.default;
    if (ref.kind === 'local') return ref.decl?.type === 'VarDecl' && isUntyped(ref.decl) && !ref.decl.init;
    if (ref.kind === 'member') return ref.hit?.source === 'script' && ref.hit.kind === 'var' && isUntyped(ref.hit.node) && !ref.hit.node.init;
    return ref.kind === 'for';
  }

  /** A Variant that Godot has nothing to hint a class for: bare, declared `Variant`, or left Variant by a failed `:=` that had no class behind it. */
  hintless(obj) {
    if (this.bareVariant(obj)) return true;
    const ref = obj?._ref;
    if (obj?.type !== 'Name' || !ref) return false;
    const decl = ref.kind === 'member' ? (ref.hit?.source === 'script' && ref.hit.kind === 'var' ? ref.hit.node : null) : ref.decl;
    if (!decl) return false;
    if (decl.type === 'Param') return isAnnotatedVariant(decl);
    if (decl.type !== 'VarDecl') return false;
    if (isAnnotatedVariant(decl)) return true;
    if (!decl.inferred || decl.isConst || !decl.init || this.open.has(decl)) return false;
    this.open.add(decl);
    const bare = this.noClass(decl.init);
    this.open.delete(decl);
    return bare;
  }

  call(e) {
    const callee = e.callee;
    if (callee.type === 'Name') {
      const ref = e._call ?? callee._ref;
      if (!ref) return null;
      if (ref.kind === 'global') return ref.hit?.kind === 'method' && ref.hit.returns === 'Variant' ? leaf(e, 'returns a Variant') : null;
      if (ref.kind === 'member') return this.method(e, ref.hit, null);
      return null;
    }
    if (callee.type !== 'Attr') return null;
    const hit = callee._hit;
    const recv = callee._recv;
    // The receiver is a Variant. Godot still finds a method through the hint its initializer
    // gives (`var d = {}` then `d.size()` is an int), so what the call returns is the hinted
    // class's answer. Without a hint (a parameter, a failed `:=`, any other Variant
    // expression) the call returns a Variant, and so does a call on a hint that lacks the method.
    const inner = this.of(callee.obj);
    if (inner) {
      if (this.bareVariant(callee.obj)) return lower(inner, 'medium');
      if (callee.obj.type !== 'Name' || this.hintless(callee.obj)) return inner;
      return this.hinted(e, callee);
    }
    const loaded = this.throughLoad(e, callee.name, recv, true);
    if (loaded) return loaded;
    const viaHit = hit?.kind ? this.method(e, hit, callee) : null;
    if (viaHit || hit?.kind) return viaHit;
    if (!hit || !this.looseReceiver(recv, hit, true)) return null;
    const cls = recv.model ? (recv.model.name ?? recv.model.className ?? hit.native) : recv.name;
    return leaf(e, `calls a method that ${tick(cls)} does not have, so Godot cannot know what it returns`, sureOf(recv));
  }

  /** The class a variable's initializer hints at: `var d = {}`, `var n = Node.new()`, `p = "a"` as a default. */
  hint(obj) {
    const ref = obj?._ref;
    if (obj?.type !== 'Name' || !ref) return null;
    let decl = null;
    if (ref.kind === 'local' || ref.kind === 'param') decl = ref.decl;
    else if (ref.kind === 'member' && ref.hit?.source === 'script' && ref.hit.kind === 'var') decl = ref.hit.node;
    const t = (decl?.init ?? decl?.default)?._t;
    if (t?.viaLoad) return t;
    return t?.k === 'inst' && !t.model && this.facts.hasClass(t.name) ? t : null;
  }

  /**
   * `x.m()` where `x` is an untyped variable with a hint: Variant when that class's `m`
   * returns Variant, or when it has no `m` at all (measured on 4.2.2 and 4.7.2, for classes
   * and for value types alike). A hint the analysis only guessed proves nothing.
   */
  hinted(e, callee) {
    const t = this.hint(callee.obj);
    if (!t) return null;
    const cls = t.viaLoad ? 'Resource' : t.name;
    const found = this.facts.resolve(cls, callee.name);
    if (found) return found.kind === 'method' && found.returns === 'Variant' ? lower(leaf(e, 'returns a Variant'), 'medium') : null;
    if (t.guessed || t.autoload || !this.facts.hasClass(cls)) return null;
    const via = t.viaLoad ? ' (`load()` promises only a Resource; `preload()` keeps the exact type)' : '';
    return lower(leaf(e, `calls a method that ${tick(cls)} does not have${via}, so Godot cannot know what it returns`), 'medium');
  }

  /** A call that resolved to a method: Variant when the declaration says so. */
  method(e, hit, callee) {
    if (!hit) return null;
    if (hit.source === 'script') {
      if (hit.kind !== 'func' || !hit.node || hit.node.bodiless) return null;
      return hit.node.ret ? null : leaf(e, 'has no return type, so it returns a Variant', 'high', true);
    }
    if (hit.source === 'native' && hit.kind === 'method' && hit.returns === 'Variant') return leaf(e, 'returns a Variant');
    return null;
  }

  index(e) {
    const inner = this.of(e.obj);
    if (inner) return inner;
    // A constant container read with a constant key is folded at compile time; a key that
    // varies makes the read a Variant (`const A = [1, 2]`, `A[i]`).
    if (this.constant(e.obj) && !this.varies(e.index)) return null;
    const t = e.obj._t;
    if (t?.k !== 'inst' || t.weak) return null;
    // `typed_array.duplicate()[0]` may keep its element type; a Dictionary's `values()[0]` does not.
    if (e.obj.type === 'Call' && (e.obj.callee.type !== 'Attr' || !e.obj.callee._hit?.owner || e.obj.callee._hit.owner === 'Array')) return null;
    if (t.name === 'Array' && !t.elem) return leaf(e, 'reads an element of an untyped Array, which is a Variant');
    if (t.name === 'Dictionary' && !t.typed) return leaf(e, 'reads a value of an untyped Dictionary, which is a Variant');
    return null;
  }

  /** Does the expression read a variable (so it cannot be folded at compile time)? */
  varies(e) {
    let found = false;
    walk(e, (n) => {
      if (n.type !== 'Name') return;
      const ref = n._ref;
      if (!ref) return;
      if (['local', 'param', 'for', 'match'].includes(ref.kind)) found = true;
      else if (ref.kind === 'member' && ref.hit?.kind === 'var' && ref.hit.node?.isConst !== true) found = true;
    });
    return found;
  }

  constant(e) {
    const ref = e?._ref;
    if (e?.type === 'Name' && ref) return ref.kind === 'const' || (ref.kind === 'member' && ref.hit?.node?.isConst === true) || ref.kind === 'enum';
    if (e?.type === 'Attr') return e._hit?.node?.isConst === true || e._hit?.kind === 'constant' || e._hit?.kind === 'enumValue';
    return false;
  }

  // ---- operators -----------------------------------------------------------------

  binary(e) {
    // `and`/`or` always make a bool.
    if (['and', 'or', '&&', '||'].includes(e.op)) return null;
    // `String % Variant` is a String from 4.7 on and a Variant before; any other `%` with a
    // Variant operand is a Variant (measured on 4.2.2 and 4.7.2).
    if (e.op === '%') {
      const left = this.of(e.left);
      if (left) return left;
      const t = e.left?._t;
      return t?.k === 'inst' && !t.weak && NUMBERS.has(t.name) ? this.of(e.right) : null;
    }
    return this.of(e.left) ?? this.of(e.right);
  }

  ternary(e) {
    const branch = this.of(e.then) ?? this.of(e.else);
    if (branch) return branch;
    const a = e.then?._t;
    const b = e.else?._t;
    if (a?.k === 'inst' && b?.k === 'inst' && !a.weak && !b.weak && a.name !== b.name && PLAIN_VALUES.has(a.name) && PLAIN_VALUES.has(b.name)) {
      return leaf(e, `has branches of different types (${tick(a.name)} and ${tick(b.name)}), so it is a Variant`);
    }
    return null;
  }
}

/** Why the right-hand side of a `:=` has no type, or null when it does (or when that is not certain). */
export function untypedInitializer(ctx, expr) {
  return new Variants(ctx).initializer(expr);
}
