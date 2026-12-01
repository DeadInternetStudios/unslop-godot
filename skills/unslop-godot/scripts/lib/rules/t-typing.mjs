// T012 (engine callbacks with the wrong signature) and T013 (mixed tabs and
// spaces).

import { defineRule } from './registry.mjs';
import { mentionsName, some, tokenIndexAt } from './util.mjs';
import { VALUE_TYPES } from '../analysis/builtins.mjs';

const tick = (s) => `\`${s}\``;

function paramText(params) {
  return params.map((p) => `${p.name}${p.type && p.type !== 'Variant' ? `: ${p.type}` : ''}`).join(', ');
}

/** `Dictionary[]` in the class reference is `Array[Dictionary]` in a script. */
const scriptType = (t) => (t.endsWith('[]') ? `Array[${t.slice(0, -2)}]` : t);
const isArrayType = (t) => t === 'Array' || t.endsWith('[]') || t.startsWith('Array[');

/**
 * Can a value of type `from` go where `to` is declared, the way Godot's override check sees it?
 * true / false, or null when a script class or an unknown name makes it undecidable.
 * Measured on Godot 4.7.2: no implicit conversions (`int` for `float`, `String` for
 * `StringName`, `Vector2i` for `Vector2` are all refused), a wider parameter and a narrower
 * return are accepted, and `void` matches only `void`.
 */
function assignable(facts, from, to) {
  if (from === to) return true;
  if (to === 'void') return false;
  if (from === 'void') return to === 'Variant' ? null : false;
  if (to === 'Variant') return true;
  if (from === 'Variant') return null;
  if (isArrayType(from) && isArrayType(to)) return true;
  if (facts.hasClass(from) && facts.hasClass(to)) return facts.isSubclassOf(from, to);
  const known = (t) => VALUE_TYPES.has(t) || facts.hasClass(t);
  return known(from) && known(to) ? false : null;
}

const hasValueReturn = (fn) => fn.body.some((stmt) => some(stmt, (n) => n.type === 'Return' && n.value && !n._lambda));

/**
 * Godot accepts extra parameters that have a default value (measured on 4.7.2:
 * `_physics_process(delta: float, extra: int = 0)` loads), but not fewer, and not extra required ones.
 */
function countMismatch(fn, expected) {
  if (fn.params.some((p) => p.rest)) return false;
  return fn.params.length < expected.length || fn.params.slice(expected.length).some((p) => !p.default);
}

defineRule({
  id: 'T012',
  family: 'T',
  title: 'Engine callback with the wrong signature',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: '`func _physics_process():` without delta, `func _ready(delta)`, `func _unhandled_input(event: InputEventKey)`, `func _ready() -> int`: an engine callback declared with other parameters or types than Godot gives it.',
  why: 'Godot calls these functions with a fixed set of arguments and checks the override against the parent: a different parameter count, a narrower or unrelated parameter type or another return type is a parse error ("The function signature doesn\'t match the parent").',
  check(ctx, rule) {
    const { facts, resolver, ast } = ctx;
    for (const fn of ctx.nodes('FuncDecl')) {
      if (!fn.name.startsWith('_') || fn.isStatic || fn.name === '_init') continue;
      const cls = fn._cls ?? ctx.model;
      const chain = resolver.chain(cls);
      if (!chain.complete || !chain.native) continue;
      // a script in the chain that defines it sets the signature
      if (chain.models.slice(1).some((m) => m.funcs.has(fn.name))) continue;
      const hit = facts.resolve(chain.native, fn.name, { kinds: ['method'] });
      if (!hit || !String(hit.flags).includes('virtual')) continue;
      const expected = hit.params;
      const docs = [`https://docs.godotengine.org/en/${facts.target.minor}/classes/class_${hit.owner.toLowerCase()}.html`];

      if (countMismatch(fn, expected)) {
        reportCount(ctx, rule, fn, hit, docs);
        continue;
      }
      fn.params.slice(0, expected.length).forEach((p, i) => {
        const want = expected[i];
        if (!p.typeRef || (p.typeRef.args?.length && p.typeRef.name !== 'Array')) return;
        const have = p.typeRef.args?.length ? 'Array' : p.typeRef.name;
        if (assignable(facts, want.type, have) !== false) return;
        const narrower = facts.hasClass(have) && facts.hasClass(want.type) && facts.isSubclassOf(have, want.type);
        ctx.report(rule, {
          s: p.typeRef.s, e: p.typeRef.e,
          message: `${tick(fn.name)} is called with ${tick(`${want.name}: ${scriptType(want.type)}`)}, but ${tick(p.name)} is declared as ${tick(have)}. Godot refuses an override with ${narrower ? 'a narrower' : 'a different'} parameter type.`,
          fix: {
            tier: 'review',
            note: narrower
              ? `Declare it as ${scriptType(want.type)} and check with \`if ${p.name} is ${have}:\` before using the narrower members.`
              : `Declare it as ${scriptType(want.type)}.`,
            edits: [{ s: p.typeRef.s, e: p.typeRef.e, text: scriptType(want.type) }],
          },
          facts: { function: fn.name, base: hit.owner, parameter: p.name, expected: want.type, declared: have },
          docs,
        });
      });
      if (fn.ret && fn.ret.name && !(fn.ret.args?.length && fn.ret.name !== 'Array')) {
        const have = fn.ret.name;
        if (assignable(facts, have, hit.returns) === false) {
          const carries = hit.returns === 'void' && hasValueReturn(fn);
          ctx.report(rule, {
            s: fn.ret.s, e: fn.ret.e,
            message: `${tick(fn.name)} returns ${tick(scriptType(hit.returns))} in Godot, but this declares ${tick(have === 'void' ? '-> void' : `-> ${have}`)}. Godot refuses a different return type on an engine callback.`,
            fix: {
              tier: 'review',
              note: carries ? `Godot ignores what ${fn.name} returns: drop the value from the return statements and declare -> void.` : `Declare it as -> ${scriptType(hit.returns)}.`,
              edits: carries ? undefined : [{ s: fn.ret.s, e: fn.ret.e, text: scriptType(hit.returns) }],
            },
            facts: { function: fn.name, base: hit.owner, expected: hit.returns, declared: have },
            docs,
          });
        }
      }
    }

    function reportCount(ctx, rule, fn, hit, docs) {
      const expected = hit.params;
      const nameTok = fn.nameTok;
      const idx = tokenIndexAt(ast, nameTok.e);
      const open = ast.tokens[idx];
      let close = idx;
      let depth = 0;
      for (let i = idx; i < ast.tokens.length; i++) {
        const t = ast.tokens[i];
        if (t.t === 'op' && t.v === '(') depth++;
        else if (t.t === 'op' && t.v === ')') { depth--; if (depth === 0) { close = i; break; } }
      }
      const closeTok = ast.tokens[close];
      let edits;
      let tier = 'auto';
      let note;
      if (open?.v === '(' && closeTok?.v === ')') {
        if (fn.params.length === 0) {
          edits = [{ s: open.e, e: closeTok.s, text: paramText(expected) }];
          note = `Declare it as ${fn.name}(${paramText(expected)}).`;
        } else if (fn.params.length > expected.length) {
          const extra = fn.params.slice(expected.length).filter((p) => !p.default);
          const used = extra.some((p) => fn.body.some((s) => mentionsName(s, p.name)));
          edits = [{ s: open.e, e: closeTok.s, text: paramText(expected) }];
          note = `Declare it as ${fn.name}(${paramText(expected)}).`;
          if (used) {
            // Dropping a parameter the body reads leaves an undeclared name behind: no edit at any tier.
            tier = 'manual';
            edits = undefined;
            note = `The body uses ${extra.map((p) => p.name).join(', ')}, and Godot never passes it. Take those uses out or get the value another way, then declare it as ${fn.name}(${paramText(expected)}).`;
          }
        } else {
          tier = 'review';
          note = `Godot passes ${expected.length} argument${expected.length === 1 ? '' : 's'} to ${fn.name}: (${paramText(expected)}).`;
        }
      }
      ctx.report(rule, {
        s: nameTok.s, e: nameTok.e,
        message: `${tick(fn.name)} is called by Godot with ${expected.length === 0 ? 'no arguments' : `${expected.length} argument${expected.length === 1 ? '' : 's'} (${paramText(expected)})`}, but is declared with ${fn.params.length}.`,
        fix: { tier, note, edits },
        facts: { function: fn.name, base: hit.owner, expected: expected.map((p) => ({ name: p.name, type: p.type })) },
        docs,
      });
    }
  },
});

// ---------------------------------------------------------------------------

defineRule({
  id: 'T013',
  family: 'T',
  title: 'Mixed tabs and spaces',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: 'A line indented with spaces in a tab-indented file (or the reverse): usually AI-pasted code.',
  why: 'Godot refuses a file that mixes tabs and spaces for indentation. Pasting a block that uses the other style breaks the whole script.',
  check(ctx, rule) {
    const { ast, file } = ctx;
    const { mixedLines, char } = ast.indent;
    if (!mixedLines.length || !char) return;
    const want = char; // '\t' or ' '
    const widthOf = (ws) => [...ws].reduce((w, c) => w + (c === '\t' ? 4 : 1), 0);
    const style = want === '\t' ? 'tabs' : 'spaces';
    for (const line of mixedLines) {
      const text = file.lineText(line);
      const ws = /^[ \t]*/.exec(text)[0];
      const lineStart = ast.lineStarts[line - 1];
      let edits;
      const width = widthOf(ws);
      if (want === '\t' && width % 4 === 0) edits = [{ s: lineStart, e: lineStart + ws.length, text: '\t'.repeat(width / 4) }];
      else if (want === ' ') edits = [{ s: lineStart, e: lineStart + ws.length, text: ' '.repeat(width) }];
      ctx.report(rule, {
        s: lineStart, e: lineStart + ws.length,
        message: `This line is indented with ${/\t/.test(ws) && / /.test(ws) ? 'a mix of tabs and spaces' : /\t/.test(ws) ? 'tabs' : 'spaces'}, but the file is indented with ${style}.`,
        fix: { tier: edits ? 'auto' : 'review', note: `Re-indent the line with ${style}.`, edits },
        facts: { fileStyle: style },
      });
    }
  },
});
