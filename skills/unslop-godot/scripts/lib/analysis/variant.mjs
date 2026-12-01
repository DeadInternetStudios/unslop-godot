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
//   * an operator with a Variant operand, except `and`/`or` (always bool) and
//     `%` (its result depends on the version)
//
// This module answers only "certainly Variant". Everything it is not sure about is
// null, so a rule built on it stays quiet instead of guessing.

const tick = (s) => `\`${s}\``;

const isUntyped = (decl) => !!decl && (decl.type === 'VarDecl' || decl.type === 'Param') && !decl.typeRef && !decl.inferred && !decl.isConst;
const isAnnotatedVariant = (decl) => !!decl && decl.typeRef?.name === 'Variant' && !decl.typeRef.args?.length;

const leaf = (node, because, confidence = 'high') => ({ node, because, confidence });
const lower = (r, confidence) => (r && confidence === 'medium' ? { ...r, confidence: 'medium' } : r);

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
    // `var a := <Variant>` is refused, and the engine goes on treating `a` as a Variant: every
    // line that builds on it is refused too (measured on the demo projects, docs/phase0.md 3c).
    if (decl?.type === 'VarDecl' && decl.inferred && !decl.isConst && decl.init && !this.open.has(decl)) {
      this.open.add(decl);
      const inner = this.of(decl.init);
      this.open.delete(decl);
      if (inner) return leaf(e, 'was declared with `:=` from a Variant value, so it is a Variant too', inner.confidence);
    }
    return null;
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
    if (recv.weak && !recv.fromPath) return false;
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
    if (!hit || !recv) return null;
    if (hit.source === 'script') {
      if (hit.kind === 'var') return isUntyped(hit.node) || isAnnotatedVariant(hit.node) ? leaf(e, 'is declared without a type in its script, so it is a Variant') : null;
      return null;
    }
    if (hit.kind) return hit.source === 'native' && hit.kind === 'property' && hit.type === 'Variant' ? leaf(e, `is a Variant property of ${tick(hit.owner)}`) : null;
    if (!this.looseReceiver(recv, hit, false)) return null;
    const cls = recv.model ? (recv.model.name ?? recv.model.className ?? hit.native) : recv.name;
    return leaf(e, `is not a property of ${tick(cls)}, so Godot cannot know its type`, recv.fromPath || recv.weak ? 'medium' : 'high');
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
    const viaHit = hit?.kind ? this.method(e, hit, callee) : null;
    if (viaHit || hit?.kind) return viaHit;
    // The receiver is a Variant. Godot still finds a method through the hint its initializer
    // gives (`var d = {}` then `d.size()` is an int), so what the call returns is the hinted
    // class's answer; a bare variable has no hint at all.
    const inner = this.of(callee.obj);
    if (inner) return this.bareVariant(callee.obj) ? lower(inner, 'medium') : this.hinted(e, callee);
    if (!hit || !this.looseReceiver(callee._recv, hit, true)) return null;
    const recv = callee._recv;
    const cls = recv.model ? (recv.model.name ?? recv.model.className ?? hit.native) : recv.name;
    return leaf(e, `calls a method that ${tick(cls)} does not have, so Godot cannot know what it returns`, recv.fromPath || recv.weak ? 'medium' : 'high');
  }

  /** The class a variable's initializer hints at: `var d = {}`, `var n = Node.new()`, `p = "a"` as a default. */
  hint(obj) {
    const ref = obj?._ref;
    if (obj?.type !== 'Name' || !ref) return null;
    let decl = null;
    if (ref.kind === 'local' || ref.kind === 'param') decl = ref.decl;
    else if (ref.kind === 'member' && ref.hit?.source === 'script' && ref.hit.kind === 'var') decl = ref.hit.node;
    const t = (decl?.init ?? decl?.default)?._t;
    return t?.k === 'inst' && !t.model && this.facts.hasClass(t.name) ? t : null;
  }

  /** `x.m()` where `x` is an untyped variable with a hint: Variant when that class's `m` returns Variant. */
  hinted(e, callee) {
    const t = this.hint(callee.obj);
    if (!t) return null;
    const found = this.facts.resolve(t.name, callee.name, { kinds: ['method'] });
    if (found?.returns === 'Variant') return lower(leaf(e, 'returns a Variant'), 'medium');
    return null;
  }

  /** A call that resolved to a method: Variant when the declaration says so. */
  method(e, hit, callee) {
    if (!hit) return null;
    if (hit.source === 'script') {
      if (hit.kind !== 'func' || !hit.node || hit.node.bodiless) return null;
      return hit.node.ret ? null : leaf(e, 'has no return type, so it returns a Variant');
    }
    if (hit.source === 'native' && hit.kind === 'method' && hit.returns === 'Variant') return leaf(e, 'returns a Variant');
    return null;
  }

  index(e) {
    const inner = this.of(e.obj);
    if (inner) return inner;
    if (this.constant(e.obj)) return null; // a constant container is read at compile time
    const t = e.obj._t;
    if (t?.k !== 'inst' || t.weak) return null;
    // `typed_array.duplicate()[0]` may keep its element type; a Dictionary's `values()[0]` does not.
    if (e.obj.type === 'Call' && (e.obj.callee.type !== 'Attr' || !e.obj.callee._hit?.owner || e.obj.callee._hit.owner === 'Array')) return null;
    if (t.name === 'Array' && !t.elem) return leaf(e, 'reads an element of an untyped Array, which is a Variant');
    if (t.name === 'Dictionary' && !t.typed) return leaf(e, 'reads a value of an untyped Dictionary, which is a Variant');
    return null;
  }

  constant(e) {
    const ref = e?._ref;
    if (e?.type === 'Name' && ref) return ref.kind === 'const' || (ref.kind === 'member' && ref.hit?.node?.isConst === true) || ref.kind === 'enum';
    if (e?.type === 'Attr') return e._hit?.node?.isConst === true || e._hit?.kind === 'constant' || e._hit?.kind === 'enumValue';
    return false;
  }

  // ---- operators -----------------------------------------------------------------

  binary(e) {
    // `and`/`or` always make a bool; the result of `%` depends on the version (String % Variant is a String in 4.7 only).
    if (['and', 'or', '&&', '||', '%'].includes(e.op)) return null;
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

export function variantOf(ctx, expr) {
  return new Variants(ctx).of(expr);
}
