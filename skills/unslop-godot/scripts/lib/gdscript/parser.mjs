// An error-tolerant GDScript 4 parser.
//
// It builds the structure rules need (declarations, function bodies, calls,
// attribute chains, type hints, node paths) and keeps going when a line does
// not parse: a broken statement becomes an `Unparsed` node holding its tokens,
// with whatever declaration it could still be salvaged into. It never throws.

import { tokenize } from './lexer.mjs';

class ParseError extends Error {
  constructor(message, tok) {
    super(message);
    this.tok = tok;
  }
}

const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '&=', '|=', '^=', '<<=', '>>=']);

// Left binding powers, lowest to highest (GDScript operator precedence).
// `parseExpr(minBp)` keeps consuming operators whose power is at least minBp.
const BINARY = new Map([
  ['or', [20, 'L']], ['||', [20, 'L']],
  ['and', [30, 'L']], ['&&', [30, 'L']],
  ['in', [50, 'L']],
  ['==', [60, 'L']], ['!=', [60, 'L']], ['<', [60, 'L']], ['>', [60, 'L']], ['<=', [60, 'L']], ['>=', [60, 'L']],
  ['|', [70, 'L']], ['^', [80, 'L']], ['&', [90, 'L']],
  ['<<', [100, 'L']], ['>>', [100, 'L']],
  ['+', [110, 'L']], ['-', [110, 'L']],
  ['*', [120, 'L']], ['/', [120, 'L']], ['%', [120, 'L']],
  ['**', [140, 'R']],
]);
const BP_TERNARY = 10;
const BP_NOT = 40;
const BP_SIGN = 130;
const BP_BITNOT = 135;
const BP_TYPE_TEST = 150;
const BP_AWAIT = 160;

const STANDALONE_ANNOTATIONS = new Set([
  '@tool', '@icon', '@static_unload', '@export_category', '@export_group', '@export_subgroup',
  '@warning_ignore_start', '@warning_ignore_restore',
]);
const DECL_KEYWORDS = new Set(['var', 'func', 'const', 'signal', 'enum', 'class', 'static']);
const LEGACY_VAR_PREFIXES = new Set(['export', 'onready', 'remote', 'master', 'puppet', 'remotesync', 'mastersync', 'puppetsync', 'sync', 'slave']);

/** Child keys per node type, for the walker. */
export const CHILD_KEYS = {
  Script: ['body'],
  ClassDecl: ['annotations', 'body'],
  FuncDecl: ['annotations', 'params', 'ret', 'body'],
  Param: ['typeRef', 'default'],
  VarDecl: ['annotations', 'typeRef', 'init', 'accessors'],
  Accessor: ['params', 'body'],
  SignalDecl: ['params'],
  EnumDecl: ['values'],
  EnumValue: ['value'],
  AnnotationStmt: ['annotation'],
  Annotation: ['args'],
  ExprStmt: ['expr'],
  Assign: ['target', 'value'],
  If: ['branches'],
  Branch: ['cond', 'body'],
  For: ['varType', 'iter', 'body'],
  While: ['cond', 'body'],
  Match: ['subject', 'cases'],
  Case: ['patterns', 'guard', 'body'],
  Return: ['value'],
  Unparsed: ['children'],
  Attr: ['obj'],
  Call: ['callee', 'args'],
  Index: ['obj', 'index'],
  Unary: ['arg'],
  Binary: ['left', 'right'],
  Is: ['value', 'typeRef'],
  As: ['value', 'typeRef'],
  Ternary: ['cond', 'then', 'else'],
  Await: ['arg'],
  ArrayLit: ['items'],
  DictLit: ['pairs'],
  Pair: ['key', 'value'],
  Lambda: ['params', 'ret', 'body'],
  TypeRef: ['args'],
};

export function forEachChild(node, fn) {
  const keys = CHILD_KEYS[node.type];
  if (!keys) return;
  for (const k of keys) {
    const v = node[k];
    if (!v) continue;
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c === 'object') fn(c); }
    else if (typeof v === 'object') fn(v);
  }
}

/** Depth-first walk. `visit(node, parent)` may return false to skip the children. */
export function walk(node, visit, parent = null) {
  if (visit(node, parent) === false) return;
  forEachChild(node, (c) => walk(c, visit, node));
}

class Parser {
  constructor(src, lexed) {
    this.src = src;
    this.tokens = lexed.tokens;
    this.i = 0;
    this.errors = [];
    this.lastReal = null;
    this.blockEndIndex = -1; // token index right after a multi-line lambda body
    this.inBody = 0; // above 0 while a function or lambda body is being read: its `var` and `const` are locals
  }

  get tok() { return this.tokens[this.i]; }
  peek(k = 1) { return this.tokens[Math.min(this.i + k, this.tokens.length - 1)]; }

  next() {
    const t = this.tokens[this.i];
    if (t.t !== 'eof') this.i++;
    if (t.t !== 'newline' && t.t !== 'indent' && t.t !== 'dedent') this.lastReal = t;
    return t;
  }

  is(t, v) { const k = this.tok; return k.t === t && (v === undefined || k.v === v); }

  /** `match` and `when` are keywords only where a statement or guard needs them. */
  isSoftKeyword(tok) { return tok.t === 'kw' && (tok.v === 'match' || tok.v === 'when'); }
  isOp(v) { return this.tok.t === 'op' && this.tok.v === v; }
  isKw(v) { return this.tok.t === 'kw' && this.tok.v === v; }

  accept(t, v) {
    return this.is(t, v) ? this.next() : null;
  }

  /** `:=`, or the spaced spelling `: =` that Godot accepts too. Returns where it sits, or null. */
  acceptInfer() {
    const first = this.tok;
    if (this.accept('op', ':=')) return { s: first.s, e: first.e };
    if (this.isOp(':') && this.peek().t === 'op' && this.peek().v === '=') {
      this.next();
      const second = this.next();
      return { s: first.s, e: second.e };
    }
    return null;
  }

  describe(tok) {
    return tok.t === 'eof' ? 'end of file' : tok.t === 'newline' ? 'end of line' : JSON.stringify(tok.v || tok.t);
  }

  expect(t, v, what) {
    if (this.is(t, v)) return this.next();
    throw new ParseError(`expected ${what ?? v ?? t}, found ${this.describe(this.tok)}`, this.tok);
  }

  node(type, startTok, props) {
    const end = this.lastReal ? this.lastReal.e : startTok.e;
    return { type, s: startTok.s, e: Math.max(end, startTok.e), l: startTok.l, ...props };
  }

  // ---- statements ---------------------------------------------------------

  parseScript() {
    const body = this.parseStatements();
    return { type: 'Script', s: 0, e: this.src.length, l: 1, body };
  }

  /** Statements until a dedent or the end of the file. */
  parseStatements() {
    const body = [];
    for (;;) {
      while (this.is('newline')) this.next();
      if (this.is('dedent') || this.is('eof')) break;
      if (this.is('indent')) {
        // Stray indentation: read the block as part of the surrounding flow.
        this.next();
        body.push(...this.parseStatements());
        this.accept('dedent');
        continue;
      }
      const startIdx = this.i;
      const startTok = this.tok;
      try {
        const stmt = this.parseStatement();
        if (Array.isArray(stmt)) body.push(...stmt); else if (stmt) body.push(stmt);
      } catch (err) {
        if (!(err instanceof ParseError)) throw err;
        body.push(this.recover(startIdx, startTok, err));
      }
    }
    return body;
  }

  recover(startIdx, startTok, err) {
    const errTok = err.tok ?? this.tok;
    this.errors.push({ line: errTok.l, col: errTok.c, message: err.message });
    let depth = 0;
    while (!this.is('eof')) {
      if (this.is('indent')) depth++;
      else if (this.is('dedent')) {
        if (depth === 0) break;
        depth--;
      } else if (this.is('newline') && depth === 0) {
        this.next();
        break;
      }
      this.next();
    }
    const toks = this.tokens.slice(startIdx, this.i).filter((t) => t.t !== 'newline' && t.t !== 'indent' && t.t !== 'dedent');
    const node = {
      type: 'Unparsed', s: startTok.s, e: toks.length ? toks[toks.length - 1].e : startTok.e, l: startTok.l,
      tokens: toks, error: err.message, errorLine: errTok.l, children: [],
    };
    // Salvage a declaration name so member tables stay useful.
    let k = 0;
    if (toks[k] && toks[k].t === 'ident' && LEGACY_VAR_PREFIXES.has(toks[k].v)) {
      node.legacy = toks[k].v;
      k++;
      if (toks[k] && toks[k].v === '(') {
        let d = 0;
        for (; k < toks.length; k++) {
          if (toks[k].v === '(') d++;
          else if (toks[k].v === ')') { d--; if (d === 0) { k++; break; } }
        }
      }
    }
    if (toks[k] && toks[k].v === 'static') k++;
    if (toks[k] && ['var', 'const', 'func', 'signal', 'class'].includes(toks[k].v) && toks[k + 1] && toks[k + 1].t === 'ident') {
      node.declares = { kind: toks[k].v, name: toks[k + 1].v };
    }
    // A broken block header still owns its indented block.
    if (this.is('indent')) {
      this.next();
      node.children = this.parseStatements();
      this.accept('dedent');
    }
    return node;
  }

  /** After the ':' of a compound statement: a block, or statements on the same line. */
  parseSuite() {
    if (this.is('newline')) {
      this.next();
      if (!this.is('indent')) throw new ParseError('expected an indented block', this.tok);
      this.next();
      const body = this.parseStatements();
      this.accept('dedent');
      return body;
    }
    if (this.is('kw') && ['if', 'for', 'while', 'match'].includes(this.tok.v)) {
      return [this.parseStatement()]; // `else: if x:` with the block on the following lines
    }
    const body = [];
    for (;;) {
      body.push(this.parseSimpleStatement());
      if (this.accept('op', ';') && !this.is('newline') && !this.is('eof') && !this.is('dedent')) continue;
      break;
    }
    if (this.is('newline')) this.next();
    return body;
  }

  parseAnnotation() {
    const t = this.expect('annot');
    const args = [];
    if (this.isOp('(')) {
      this.next();
      while (!this.isOp(')')) {
        args.push(this.parseExpr());
        if (!this.accept('op', ',')) break;
      }
      this.expect('op', ')');
    }
    return this.node('Annotation', t, { name: t.v, args });
  }

  parseStatement() {
    const t = this.tok;
    if (t.t === 'annot') return this.parseAnnotated();

    if (t.t === 'kw') {
      switch (t.v) {
        case 'extends': return this.finishSimple(this.parseExtends());
        case 'class_name': return this.finishSimple(this.parseClassName());
        case 'class': return this.parseClass();
        case 'signal': return this.finishSimple(this.parseSignal());
        case 'enum': return this.finishSimple(this.parseEnum());
        case 'func':
          if (this.peek().t === 'ident' || this.peek().t === 'kw') return this.parseFunc(false);
          break;
        case 'static': {
          const nx = this.peek();
          if (nx.t === 'kw' && nx.v === 'func') { this.next(); const f = this.parseFunc(true); f.s = t.s; f.l = t.l; return f; }
          if (nx.t === 'kw' && nx.v === 'var') { this.next(); const v = this.parseVar(true); v.s = t.s; v.l = t.l; return this.finishSimple(v); }
          break;
        }
        case 'var': return this.finishSimple(this.parseVar(false, this.inBody > 0));
        case 'const': return this.finishSimple(this.parseConst(this.inBody > 0));
        case 'if': return this.parseIf();
        case 'for': return this.parseFor();
        case 'while': return this.parseWhile();
        case 'match': {
          const nx = this.peek();
          const asName = nx.t === 'newline' || (nx.t === 'op' && (ASSIGN_OPS.has(nx.v) || ['.', ':=', ',', ')', ';'].includes(nx.v)));
          if (!asName) return this.parseMatch();
          break;
        }
        default: break;
      }
    }
    return this.finishSimple(this.parseSimpleStatement());
  }

  finishSimple(node) {
    if (!node.blockEnded) this.endOfSimple();
    return node;
  }

  parseAnnotated() {
    const annotations = [];
    for (;;) {
      annotations.push(this.parseAnnotation());
      if (this.is('annot')) continue;
      if (this.is('newline') && !annotations.every((a) => STANDALONE_ANNOTATIONS.has(a.name))) {
        const after = this.peek();
        if (after.t === 'annot' || (after.t === 'kw' && DECL_KEYWORDS.has(after.v))) {
          this.next();
          if (this.is('annot')) continue;
        }
      }
      break;
    }
    if (this.is('kw') && DECL_KEYWORDS.has(this.tok.v)) {
      const decl = this.parseStatement();
      const target = Array.isArray(decl) ? decl[0] : decl;
      if (target) {
        target.annotations = [...annotations, ...(target.annotations ?? [])];
        target.s = annotations[0].s;
        target.l = annotations[0].l;
      }
      return decl;
    }
    const stmts = annotations.map((a) => ({ type: 'AnnotationStmt', s: a.s, e: a.e, l: a.l, annotation: a }));
    this.accept('newline');
    return stmts;
  }

  endOfSimple() {
    if (this.blockEndIndex === this.i) return; // the statement ended with a multi-line lambda
    if (this.is('newline')) { this.next(); return; }
    if (this.isOp(';')) { this.next(); return; }
    if (this.is('dedent') || this.is('eof')) return;
    throw new ParseError(`unexpected ${this.describe(this.tok)}`, this.tok);
  }

  parseSimpleStatement() {
    const t = this.tok;
    if (t.t === 'kw') {
      switch (t.v) {
        case 'return': {
          this.next();
          let value = null;
          const k = this.tok;
          const ends = k.t === 'newline' || k.t === 'eof' || k.t === 'dedent' || (k.t === 'op' && [';', ')', ',', ']', '}'].includes(k.v));
          if (!ends) value = this.parseExpr();
          return this.node('Return', t, { value });
        }
        case 'pass': this.next(); return this.node('Pass', t, {});
        case 'break': this.next(); return this.node('Break', t, {});
        case 'continue': this.next(); return this.node('Continue', t, {});
        case 'breakpoint': this.next(); return this.node('Breakpoint', t, {});
        case 'var': return this.parseVar(false, true);
        case 'const': return this.parseConst(true);
        default: break;
      }
    }
    const expr = this.parseExpr();
    if (this.tok.t === 'op' && ASSIGN_OPS.has(this.tok.v)) {
      const op = this.next().v;
      const value = this.parseExpr();
      return this.node('Assign', t, { target: expr, op, value });
    }
    return this.node('ExprStmt', t, { expr });
  }

  parseDottedName() {
    const first = this.expect('ident', undefined, 'a class name');
    let name = first.v;
    while (this.isOp('.')) { this.next(); name += `.${this.expect('ident').v}`; }
    return { kind: 'class', value: name, tok: first };
  }

  parseExtendsTarget() {
    if (this.is('str')) {
      const s = this.next();
      return { kind: 'path', value: s.content, tok: s };
    }
    return this.parseDottedName();
  }

  parseExtends() {
    const t = this.next();
    const target = this.parseExtendsTarget();
    return this.node('ExtendsDecl', t, { target });
  }

  parseClassName() {
    const t = this.next();
    const name = this.expect('ident', undefined, 'a class name');
    let legacyIcon = null;
    if (this.isOp(',')) { this.next(); legacyIcon = this.accept('str'); } // Godot 3: class_name Foo, "icon.png"
    let extendsTarget = null;
    if (this.accept('kw', 'extends')) extendsTarget = this.parseExtendsTarget();
    return this.node('ClassNameDecl', t, { name: name.v, nameTok: name, extends: extendsTarget, legacyIcon: legacyIcon?.content, legacyIconTok: legacyIcon ?? null });
  }

  parseClass() {
    const t = this.next();
    const name = this.expect('ident', undefined, 'a class name');
    let extendsTarget = null;
    if (this.accept('kw', 'extends')) extendsTarget = this.parseExtendsTarget();
    this.expect('op', ':');
    const body = this.parseSuite();
    return this.node('ClassDecl', t, { name: name.v, nameTok: name, extends: extendsTarget, body, annotations: [] });
  }

  parseSignal() {
    const t = this.next();
    const name = this.expect('ident', undefined, 'a signal name');
    const params = this.isOp('(') ? this.parseParams() : [];
    return this.node('SignalDecl', t, { name: name.v, nameTok: name, params });
  }

  parseEnum() {
    const t = this.next();
    const name = this.is('ident') ? this.next() : null;
    this.expect('op', '{');
    const values = [];
    while (!this.isOp('}')) {
      const key = this.next();
      if (key.t !== 'ident' && key.t !== 'kw') throw new ParseError('expected an enum value name', key);
      const value = this.accept('op', '=') ? this.parseExpr() : null;
      values.push(this.node('EnumValue', key, { name: key.v, value }));
      if (!this.accept('op', ',')) break;
    }
    this.expect('op', '}');
    return this.node('EnumDecl', t, { name: name?.v ?? null, nameTok: name, values });
  }

  parseParams() {
    this.expect('op', '(');
    const params = [];
    while (!this.isOp(')')) {
      const start = this.tok;
      const rest = !!this.accept('op', '...');
      const name = this.next();
      if (name.t !== 'ident' && name.t !== 'kw') throw new ParseError('expected a parameter name', name);
      let typeRef = null;
      let init = null;
      let inferred = false;
      let inferAt = null;
      if ((inferAt = this.acceptInfer())) { inferred = true; init = this.parseExpr(); }
      else {
        if (this.accept('op', ':')) typeRef = this.parseType();
        if (this.accept('op', '=')) init = this.parseExpr();
      }
      params.push(this.node('Param', start, { name: name.v, nameTok: name, typeRef, default: init, inferred, inferAt, rest }));
      if (!this.accept('op', ',')) break;
    }
    this.expect('op', ')');
    return params;
  }

  parseFunc(isStatic) {
    const t = this.next();
    const name = this.next();
    const params = this.parseParams();
    const ret = this.accept('op', '->') ? this.parseType() : null;
    if (this.is('newline') || this.is('eof') || this.is('dedent')) {
      // `@abstract func f() -> int` has no body (Godot 4.5).
      return this.node('FuncDecl', t, { name: name.v, nameTok: name, params, ret, body: [], isStatic, annotations: [], bodiless: true });
    }
    this.expect('op', ':');
    this.inBody++;
    let body;
    try { body = this.parseSuite(); } finally { this.inBody--; }
    return this.node('FuncDecl', t, { name: name.v, nameTok: name, params, ret, body, isStatic, annotations: [] });
  }

  parseVar(isStatic, local = false) {
    const t = this.next();
    const nameTok = this.next();
    if (nameTok.t !== 'ident' && !this.isSoftKeyword(nameTok)) throw new ParseError('expected a variable name', nameTok);
    let typeRef = null;
    let init = null;
    let inferred = false;
    let inferAt = null;
    if ((inferAt = this.acceptInfer())) {
      inferred = true;
      init = this.parseExpr();
    } else {
      if (this.isOp(':')) {
        const after = this.peek();
        const accessorStart = after.t === 'newline' || (after.t === 'ident' && (after.v === 'get' || after.v === 'set') && ['(', '=', ':', ','].includes(this.peek(2).v));
        if (!accessorStart) { this.next(); typeRef = this.parseType(); }
      }
      if (this.accept('op', '=')) init = this.parseExpr();
    }
    let accessors = null;
    let blockEnded = false;
    if (!local && this.isOp(':')) {
      const r = this.parseAccessors();
      accessors = r.accessors;
      blockEnded = r.blockEnded;
    }
    return this.node('VarDecl', t, { name: nameTok.v, nameTok, typeRef, inferred, inferAt, init, isConst: false, isStatic, local, annotations: [], accessors, blockEnded });
  }

  parseAccessors() {
    this.expect('op', ':');
    const out = [];
    const readOne = () => {
      const kind = this.next();
      if (kind.t !== 'ident' || (kind.v !== 'get' && kind.v !== 'set')) throw new ParseError('expected get or set', kind);
      const params = this.isOp('(') ? this.parseParams() : [];
      if (this.accept('op', '=')) {
        const target = this.expect('ident');
        out.push(this.node('Accessor', kind, { kind: kind.v, params, body: [], ref: target.v }));
        return;
      }
      this.expect('op', ':');
      this.inBody++;
      let body;
      try { body = this.parseSuite(); } finally { this.inBody--; }
      out.push(this.node('Accessor', kind, { kind: kind.v, params, body, ref: null }));
    };
    if (this.is('newline')) {
      this.next();
      this.expect('indent');
      while (!this.is('dedent') && !this.is('eof')) {
        while (this.is('newline')) this.next();
        if (this.is('dedent')) break;
        readOne();
      }
      this.accept('dedent');
      return { accessors: out, blockEnded: true };
    }
    readOne();
    while (this.accept('op', ',')) readOne();
    return { accessors: out, blockEnded: false };
  }

  parseConst(local = false) {
    const t = this.next();
    const nameTok = this.expect('ident', undefined, 'a constant name');
    let typeRef = null;
    let inferred = false;
    let inferAt = null;
    let init;
    if ((inferAt = this.acceptInfer())) { inferred = true; init = this.parseExpr(); }
    else {
      if (this.accept('op', ':')) typeRef = this.parseType();
      this.expect('op', '=');
      init = this.parseExpr();
    }
    return this.node('VarDecl', t, { name: nameTok.v, nameTok, typeRef, inferred, inferAt, init, isConst: true, isStatic: false, local, annotations: [], accessors: null });
  }

  parseIf() {
    const t = this.tok;
    const branches = [];
    this.next();
    for (;;) {
      const bt = this.lastReal;
      const cond = this.parseExpr();
      this.expect('op', ':');
      const body = this.parseSuite();
      branches.push({ type: 'Branch', s: bt.s, e: this.lastReal?.e ?? bt.e, l: bt.l, cond, body });
      while (this.is('newline')) this.next();
      if (this.isKw('elif')) { this.next(); continue; }
      if (this.isKw('else')) {
        const et = this.next();
        this.expect('op', ':');
        const body2 = this.parseSuite();
        branches.push({ type: 'Branch', s: et.s, e: this.lastReal?.e ?? et.e, l: et.l, cond: null, body: body2 });
      }
      break;
    }
    return this.node('If', t, { branches });
  }

  parseFor() {
    const t = this.next();
    const v = this.next();
    if (v.t !== 'ident' && !this.isSoftKeyword(v)) throw new ParseError('expected a loop variable', v);
    const varType = this.accept('op', ':') ? this.parseType() : null;
    this.expect('kw', 'in', 'in');
    const iter = this.parseExpr();
    this.expect('op', ':');
    const body = this.parseSuite();
    return this.node('For', t, { varName: v.v, varTok: v, varType, iter, body });
  }

  parseWhile() {
    const t = this.next();
    const cond = this.parseExpr();
    this.expect('op', ':');
    const body = this.parseSuite();
    return this.node('While', t, { cond, body });
  }

  parseMatch() {
    const t = this.next();
    const subject = this.parseExpr();
    this.expect('op', ':');
    this.expect('newline');
    this.expect('indent');
    const cases = [];
    while (!this.is('dedent') && !this.is('eof')) {
      while (this.is('newline')) this.next();
      if (this.is('dedent')) break;
      const startIdx = this.i;
      const ct = this.tok;
      try {
        const patterns = [];
        for (;;) {
          if (this.isKw('var')) {
            const vt = this.next();
            const nm = this.expect('ident');
            patterns.push(this.node('PatternBind', vt, { name: nm.v }));
          } else patterns.push(this.parseExpr());
          if (!this.accept('op', ',')) break;
        }
        const guard = this.accept('kw', 'when') ? this.parseExpr() : null;
        this.expect('op', ':');
        const body = this.parseSuite();
        cases.push(this.node('Case', ct, { patterns, guard, body }));
      } catch (err) {
        if (!(err instanceof ParseError)) throw err;
        cases.push(this.recover(startIdx, ct, err));
      }
    }
    this.accept('dedent');
    return this.node('Match', t, { subject, cases });
  }

  // ---- types --------------------------------------------------------------

  parseType() {
    const t = this.tok;
    if (t.t === 'kw' && t.v === 'void') {
      this.next();
      return this.node('TypeRef', t, { name: 'void', path: ['void'], args: [] });
    }
    const first = this.next();
    if (first.t !== 'ident') throw new ParseError('expected a type', first);
    const path = [first.v];
    while (this.isOp('.')) { this.next(); path.push(this.expect('ident').v); }
    const args = [];
    if (this.isOp('[')) {
      this.next();
      while (!this.isOp(']')) {
        args.push(this.parseType());
        if (!this.accept('op', ',')) break;
      }
      this.expect('op', ']');
    }
    return this.node('TypeRef', t, { name: path.join('.'), path, args });
  }

  // ---- expressions --------------------------------------------------------

  parseExpr(minBp = 0) {
    let left = this.parsePrefix();
    if (left.type === 'Lambda' && left.blockBody && !left.parenthesized) return left; // a block ends the statement
    for (;;) {
      const t = this.tok;
      if (t.t === 'op') {
        if (t.v === '.') {
          if (this.peek().t === 'op' && this.peek().v === '.') break; // `..` rest marker in patterns
          this.next();
          const nm = this.next();
          if (nm.t !== 'ident' && nm.t !== 'kw') throw new ParseError('expected a member name after "."', nm);
          left = { type: 'Attr', s: left.s, e: nm.e, l: left.l, obj: left, name: nm.v, nameTok: nm };
          continue;
        }
        if (t.v === '(') {
          this.next();
          const args = [];
          while (!this.isOp(')')) {
            args.push(this.parseExpr());
            if (!this.accept('op', ',')) break;
          }
          const close = this.expect('op', ')');
          left = { type: 'Call', s: left.s, e: close.e, l: left.l, callee: left, args, open: t, close };
          continue;
        }
        if (t.v === '[') {
          this.next();
          const index = this.parseExpr();
          const close = this.expect('op', ']');
          left = { type: 'Index', s: left.s, e: close.e, l: left.l, obj: left, index };
          continue;
        }
        const info = BINARY.get(t.v);
        if (info && info[0] >= minBp) {
          this.next();
          const right = this.parseExpr(info[1] === 'R' ? info[0] : info[0] + 1);
          left = { type: 'Binary', s: left.s, e: right.e, l: left.l, op: t.v, left, right };
          continue;
        }
        break;
      }
      if (t.t !== 'kw') break;
      if (t.v === 'and' || t.v === 'or' || t.v === 'in') {
        const info = BINARY.get(t.v);
        if (info[0] < minBp) break;
        this.next();
        const right = this.parseExpr(info[0] + 1);
        left = { type: 'Binary', s: left.s, e: right.e, l: left.l, op: t.v, left, right };
        continue;
      }
      if (t.v === 'not' && this.peek().t === 'kw' && this.peek().v === 'in') {
        if (50 < minBp) break;
        this.next();
        this.next();
        const right = this.parseExpr(51);
        left = { type: 'Binary', s: left.s, e: right.e, l: left.l, op: 'not in', left, right };
        continue;
      }
      if (t.v === 'is' || t.v === 'as') {
        if (BP_TYPE_TEST < minBp) break;
        this.next();
        const negated = t.v === 'is' && !!this.accept('kw', 'not');
        const typeRef = this.parseType();
        left = t.v === 'is'
          ? { type: 'Is', s: left.s, e: typeRef.e, l: left.l, value: left, typeRef, negated }
          : { type: 'As', s: left.s, e: typeRef.e, l: left.l, value: left, typeRef };
        continue;
      }
      if (t.v === 'if') {
        if (BP_TERNARY < minBp) break;
        this.next();
        const cond = this.parseExpr(BP_TERNARY + 1);
        this.expect('kw', 'else', 'else');
        const orelse = this.parseExpr(BP_TERNARY);
        left = { type: 'Ternary', s: left.s, e: orelse.e, l: left.l, cond, then: left, else: orelse };
        continue;
      }
      break;
    }
    return left;
  }

  parsePrefix() {
    const t = this.tok;
    switch (t.t) {
      case 'num': {
        this.next();
        const isFloat = !/^0[xXbB]/.test(t.v) && /[.eE]/.test(t.v);
        return this.node('Literal', t, { kind: isFloat ? 'float' : 'int', raw: t.v });
      }
      case 'str': {
        this.next();
        const kind = t.prefix === '&' ? 'stringname' : t.prefix === '^' ? 'nodepath' : 'string';
        return this.node('Literal', t, { kind, raw: t.v, value: t.content, tok: t });
      }
      case 'nodepath': this.next(); return this.node('NodePath', t, { raw: t.v });
      case 'unique': this.next(); return this.node('Unique', t, { raw: t.v, name: t.v.slice(1).replace(/^["']|["']$/g, '') });
      case 'ident': this.next(); return this.node('Name', t, { name: t.v, tok: t });
      case 'kw': return this.parseKeywordPrefix(t);
      case 'op': return this.parseOpPrefix(t);
      default: throw new ParseError(`unexpected ${this.describe(t)} in an expression`, t);
    }
  }

  parseKeywordPrefix(t) {
    switch (t.v) {
      case 'true': case 'false': this.next(); return this.node('Literal', t, { kind: 'bool', raw: t.v });
      case 'null': this.next(); return this.node('Literal', t, { kind: 'null', raw: 'null' });
      case 'self': this.next(); return this.node('Self', t, {});
      case 'super': this.next(); return this.node('Super', t, {});
      case 'preload': case 'assert': case 'void': this.next(); return this.node('Name', t, { name: t.v, tok: t, keyword: true });
      case 'await': {
        this.next();
        const arg = this.parseExpr(BP_AWAIT);
        return { type: 'Await', s: t.s, e: arg.e, l: t.l, arg };
      }
      case 'not': {
        this.next();
        const arg = this.parseExpr(BP_NOT);
        return { type: 'Unary', s: t.s, e: arg.e, l: t.l, op: 'not', arg };
      }
      case 'func': return this.parseLambda();
      case 'match': case 'when': this.next(); return this.node('Name', t, { name: t.v, tok: t });
      default: throw new ParseError(`unexpected keyword ${JSON.stringify(t.v)} in an expression`, t);
    }
  }

  parseOpPrefix(t) {
    switch (t.v) {
      case '-': case '+': case '~': case '!': {
        this.next();
        const arg = this.parseExpr(t.v === '~' ? BP_BITNOT : t.v === '!' ? BP_NOT : BP_SIGN);
        const node = { type: 'Unary', s: t.s, e: arg.e, l: t.l, op: t.v === '!' ? 'not' : t.v, arg };
        if (t.v === '!') node.bang = true;
        return node;
      }
      case '(': {
        this.next();
        const inner = this.parseExpr();
        const close = this.expect('op', ')');
        inner.parenthesized = true;
        inner.outerS = t.s;
        inner.outerE = close.e;
        return inner;
      }
      case '[': return this.parseArray();
      case '{': return this.parseDict();
      default: throw new ParseError(`unexpected ${JSON.stringify(t.v)} in an expression`, t);
    }
  }

  isRestMarker() {
    return this.isOp('.') && this.peek().t === 'op' && this.peek().v === '.';
  }

  parseArray() {
    const t = this.next();
    const items = [];
    while (!this.isOp(']')) {
      if (this.isRestMarker()) { const rt = this.next(); this.next(); items.push(this.node('Rest', rt, {})); }
      else items.push(this.parseExpr());
      if (!this.accept('op', ',')) break;
    }
    const close = this.expect('op', ']');
    return { type: 'ArrayLit', s: t.s, e: close.e, l: t.l, items };
  }

  parseDict() {
    const t = this.next();
    const pairs = [];
    while (!this.isOp('}')) {
      const pt = this.tok;
      if (this.isRestMarker()) { this.next(); this.next(); pairs.push(this.node('Rest', pt, {})); }
      else if (this.is('ident') && this.peek().t === 'op' && this.peek().v === '=') {
        const key = this.next();
        this.next();
        const value = this.parseExpr();
        pairs.push(this.node('Pair', pt, { key: this.node('Literal', key, { kind: 'string', raw: key.v, value: key.v }), value, lua: true }));
      } else {
        const key = this.parseExpr();
        this.expect('op', ':');
        const value = this.parseExpr();
        pairs.push(this.node('Pair', pt, { key, value, lua: false }));
      }
      if (!this.accept('op', ',')) break;
    }
    const close = this.expect('op', '}');
    return { type: 'DictLit', s: t.s, e: close.e, l: t.l, pairs };
  }

  parseLambda() {
    const t = this.next();
    const name = this.is('ident') ? this.next().v : null;
    const params = this.parseParams();
    const ret = this.accept('op', '->') ? this.parseType() : null;
    this.expect('op', ':');
    let body;
    let blockBody = false;
    if (this.is('newline')) {
      this.next();
      this.expect('indent');
      this.inBody++;
      try { body = this.parseStatements(); } finally { this.inBody--; }
      this.accept('dedent');
      blockBody = true;
      this.blockEndIndex = this.i;
    } else {
      body = [this.parseSimpleStatement()];
      while (this.isOp(';')) {
        this.next();
        if (this.isOp(')') || this.isOp(',') || this.isOp(']') || this.isOp('}') || this.is('newline')) break;
        body.push(this.parseSimpleStatement());
      }
    }
    return this.node('Lambda', t, { name, params, ret, body, blockBody });
  }
}

/** Parse GDScript source text. Never throws. */
export function parseGDScript(src) {
  const lexed = tokenize(src);
  const parser = new Parser(src, lexed);
  let script;
  try {
    script = parser.parseScript();
  } catch (err) {
    script = { type: 'Script', s: 0, e: src.length, l: 1, body: [] };
    parser.errors.push({ line: 1, col: 1, message: `internal parser error: ${err.message}` });
  }
  script.src = src;
  script.tokens = lexed.tokens;
  script.comments = lexed.comments;
  script.lineStarts = lexed.lineStarts;
  script.indent = lexed.indent;
  script.errors = parser.errors;
  script.lexErrors = lexed.errors;
  return script;
}
