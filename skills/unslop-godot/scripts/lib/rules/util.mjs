// Helpers the rules share: reading calls and assignments, finding names in an
// expression, and the docs link for the project's Godot version.

import { forEachChild } from '../gdscript/parser.mjs';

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
