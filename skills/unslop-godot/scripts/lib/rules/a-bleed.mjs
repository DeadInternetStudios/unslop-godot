// A003: Python written into a GDScript file.
//
// Not flagged, because they are valid GDScript: len(), range(), str(), print(),
// pass, elif, and/or/not, `in`.

import { defineRule } from './registry.mjs';
import { tokenGroup } from './util.mjs';
import { dict } from '../util/dict.mjs';

const tick = (s) => `\`${s}\``;

const PY_CONSTANTS = dict({ True: 'true', False: 'false', None: 'null' });
const PY_TYPES = dict({ str: 'String', list: 'Array', dict: 'Dictionary', tuple: 'Array', List: 'Array', Dict: 'Dictionary', Any: 'Variant' });
const PY_DECORATORS = dict({
  '@staticmethod': 'Write `static func name():` instead.',
  '@classmethod': 'GDScript has no class methods. Use `static func`, or an autoload.',
  '@property': 'Use a property with set/get blocks: `var x: int:\\n\\tget: return _x`.',
  '@dataclass': 'Use a Resource with @export variables, or a plain class_name script.',
  '@abstractmethod': 'GDScript has no abstract methods before 4.5; use @abstract on 4.5+, or push_error in the base method.',
  '@override': 'GDScript needs no override marker. Delete the line.',
  '@Override': 'GDScript needs no override marker. Delete the line.',
  '@overload': 'GDScript has no overloads. Use default parameter values.',
});

const STATEMENT_ADVICE = dict({
  def: 'Functions are declared with `func`.',
  import: 'GDScript has no import. Reach other scripts with class_name, preload("res://...") or an autoload.',
  from: 'GDScript has no import. Reach other scripts with class_name, preload("res://...") or an autoload.',
  try: 'GDScript has no exceptions, so there is no try/except. Check return values and use is_instance_valid(), has_method(), or a guard before the call.',
  except: 'GDScript has no exceptions, so there is no try/except. Check return values and guard the call.',
  finally: 'GDScript has no try/finally. Put the cleanup after the call, or use a guard.',
  raise: 'GDScript has no raise. Use push_error("message") and return, or assert(condition, "message").',
  with: 'GDScript has no with-blocks. Open and close the resource explicitly (FileAccess.open, then let it go out of scope).',
  global: 'GDScript has no global statement. Use a member variable or an autoload.',
  nonlocal: 'GDScript has no nonlocal. A lambda cannot reassign an outer local: use an Array or Dictionary holder, or a member variable.',
  async: 'GDScript has no async. Use `await` on a signal or coroutine call.',
  del: 'GDScript has no del. Use queue_free() for nodes, erase() on Arrays and Dictionaries, or set the variable to null.',
});

defineRule({
  id: 'A003',
  family: 'A',
  title: 'Python bleed',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'Python syntax in GDScript: True/False/None, def, import, try/except, f-strings, comprehensions, lambda, keyword arguments, //, Python type names.',
  why: 'GDScript looks like Python but is not. These constructs do not parse, so the script fails to load.',
  check(ctx, rule) {
    const { ast, file, facts } = ctx;
    const declared = (name) => ctx.project.classNames.has(name) || ctx.project.autoloads.has(name) || ctx.project.declared.has(name) || !!ctx.resolver.findClassModel(name, ctx.model);

    // True / False / None
    for (const n of ctx.nodes('Name')) {
      const to = PY_CONSTANTS[n.name];
      if (!to || n._ref?.kind !== 'unknown' || declared(n.name)) continue;
      ctx.report(rule, {
        s: n.s, e: n.e,
        message: `${tick(n.name)} is Python; GDScript spells it ${tick(to)}.`,
        fix: { tier: 'auto', note: `Use ${to}.`, edits: [{ s: n.s, e: n.e, text: to }] },
        facts: { from: n.name, to },
      });
    }
    // x is None / x is not None
    for (const n of ctx.nodes('Is')) {
      if (n.typeRef.name !== 'None') continue;
      ctx.report(rule, {
        s: n.s, e: n.e,
        message: '`is None` is Python; GDScript compares with null: `== null` / `!= null`.',
        fix: { tier: 'auto', note: 'Compare with null.', edits: [{ s: n.value.e, e: n.typeRef.e, text: n.negated ? ' != null' : ' == null' }] },
        facts: { from: 'is None', to: '== null' },
      });
    }
    // Python type names in hints
    for (const t of ctx.nodes('TypeRef')) {
      const first = t.path?.[0];
      if (!first || declared(first)) continue;
      const parent = t._p;
      if (first === 'None') {
        if (parent?.type === 'FuncDecl' && parent.ret === t) {
          ctx.report(rule, {
            s: t.s, e: t.e,
            message: '`-> None` is Python; a GDScript function that returns nothing is `-> void`.',
            fix: { tier: 'auto', note: 'Use void.', edits: [{ s: t.s, e: t.e, text: 'void' }] },
          });
        }
        continue;
      }
      const to = PY_TYPES[first];
      if (!to || facts.hasClass(first)) continue;
      ctx.report(rule, {
        s: t.s, e: t.s + first.length,
        message: `${tick(first)} is a Python type; GDScript calls it ${tick(to)}.`,
        fix: { tier: 'auto', note: `Use ${to}.`, edits: [{ s: t.s, e: t.s + first.length, text: to }] },
        facts: { from: first, to },
      });
    }
    // decorators
    for (const a of ctx.nodes('Annotation')) {
      const advice = PY_DECORATORS[a.name];
      if (!advice) continue;
      ctx.report(rule, {
        s: a.s, e: a.s + a.name.length,
        message: `${tick(a.name)} is a Python decorator, not a GDScript annotation. ${advice}`,
        fix: { tier: 'review', note: advice },
      });
    }

    // statements that did not parse
    for (const u of ctx.nodes('Unparsed')) {
      const toks = u.tokens;
      const first = toks[0];
      if (!first) continue;
      const word = first.v;
      if (first.t === 'ident' && word === 'def' && toks[1]?.t === 'ident' && toks[2]?.v === '(') {
        const edits = [{ s: first.s, e: first.e, text: 'func' }];
        let message = '`def` is Python; GDScript declares functions with `func`.';
        if (toks[1].v === '__init__') { edits.push({ s: toks[1].s, e: toks[1].e, text: '_init' }); message += ' `__init__` is `_init` in GDScript.'; }
        if (toks[3]?.v === 'self') {
          const next = toks[4];
          edits.push({ s: toks[3].s, e: next && next.v === ',' ? toks[5]?.s ?? next.e : toks[3].e, text: '' });
        }
        ctx.report(rule, { s: first.s, e: first.e, message, fix: { tier: 'review', note: 'Declare it with func; GDScript methods have no explicit self parameter.', edits }, facts: { from: 'def', to: 'func' } });
        continue;
      }
      if (first.t === 'kw' && word === 'class' && toks[1]?.t === 'ident' && toks[2]?.v === '(') {
        const g = tokenGroup(toks, 2);
        if (g && g.args.length === 1 && g.args[0].length) {
          const base = file.src.slice(g.args[0][0].s, g.args[0][g.args[0].length - 1].e);
          ctx.report(rule, {
            s: first.s, e: first.e,
            message: '`class Name(Base):` is Python; GDScript writes `class Name extends Base:`.',
            fix: { tier: 'review', note: 'Use extends.', edits: [{ s: toks[2].s, e: toks[g.close].e, text: ` extends ${base}` }] },
          });
          continue;
        }
      }
      if (first.t === 'ident' && STATEMENT_ADVICE[word] && !declared(word)) {
        const second = toks[1];
        const looksPython = word === 'try' || word === 'finally' ? second?.v === ':'
          : word === 'except' || word === 'with' || word === 'raise' || word === 'del' || word === 'global' || word === 'nonlocal' ? !!second && second.v !== '=' && second.v !== '.'
            : word === 'import' || word === 'from' ? second?.t === 'ident' && (word === 'import' || toks.some((t) => t.v === 'import'))
              : word === 'async' ? second?.v === 'def' || second?.v === 'func'
                : false;
        if (looksPython) {
          ctx.report(rule, {
            s: first.s, e: first.e,
            message: `${tick(word)} is Python. ${STATEMENT_ADVICE[word]}`,
            fix: { tier: 'review', note: STATEMENT_ADVICE[word] },
            facts: { from: word },
          });
          continue;
        }
      }
      // keyword arguments and lambda inside a statement that failed to parse
      if (word !== 'func' && word !== 'static') {
        const stack = [];
        let reported = false;
        for (let i = 0; i < toks.length && !reported; i++) {
          const t = toks[i];
          if (t.t === 'op' && (t.v === '(' || t.v === '[' || t.v === '{')) stack.push(t.v);
          else if (t.t === 'op' && (t.v === ')' || t.v === ']' || t.v === '}')) stack.pop();
          else if (t.t === 'ident' && stack[stack.length - 1] === '(' && toks[i + 1]?.t === 'op' && toks[i + 1].v === '=' && (toks[i - 1]?.v === '(' || toks[i - 1]?.v === ',')) {
            ctx.report(rule, {
              s: t.s, e: toks[i + 1].e,
              message: `${tick(`${t.v}=...`)} is a Python keyword argument. GDScript has no keyword arguments: pass the values in order.`,
              fix: { tier: 'review', note: 'Pass the arguments by position, in the order the function declares them.' },
              facts: { from: 'keyword argument' },
            });
            reported = true;
          } else if (t.t === 'ident' && t.v === 'lambda' && (toks[i + 1]?.t === 'ident' || toks[i + 1]?.v === ':') && !declared('lambda')) {
            ctx.report(rule, {
              s: t.s, e: t.e,
              message: '`lambda x: ...` is Python; GDScript lambdas are `func(x): ...`.',
              fix: { tier: 'review', note: 'Write func(x): return ... (or func(x): expression).' },
              facts: { from: 'lambda', to: 'func' },
            });
            reported = true;
          }
        }
      }
    }

    // token-level patterns: f-strings, comprehensions, //
    const toks = ast.tokens;
    const brackets = [];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.t === 'op') {
        if (t.v === '(' || t.v === '[' || t.v === '{') brackets.push({ open: t.v, func: false });
        else if (t.v === ')' || t.v === ']' || t.v === '}') brackets.pop();
        else if (t.v === '/' && toks[i + 1]?.t === 'op' && (toks[i + 1].v === '/' || toks[i + 1].v === '/=') && toks[i + 1].s === t.e) {
          ctx.report(rule, {
            s: t.s, e: toks[i + 1].e,
            message: '`//` (floor division) is Python. GDScript has no `//`: use `floori(a / b)` for floats, or `a / b` with two ints.',
            fix: { tier: 'review', note: 'Use floori(a / b), or int division of two ints.' },
            facts: { from: '//' },
          });
        }
      } else if (t.t === 'kw' && t.v === 'func') {
        if (brackets.length) brackets[brackets.length - 1].func = true;
      } else if (t.t === 'kw' && t.v === 'for') {
        const top = brackets[brackets.length - 1];
        const prev = toks[i - 1];
        if (top && (top.open === '[' || top.open === '{') && !top.func && prev && prev.t !== 'newline' && prev.t !== 'indent' && prev.t !== 'dedent') {
          ctx.report(rule, {
            s: t.s, e: t.e,
            message: 'A list or dict comprehension is Python. GDScript has none: build the Array with a for loop, or use `map()` / `filter()` with a lambda.',
            fix: { tier: 'review', note: 'Write a loop that appends to an Array, or use Array.map / Array.filter.' },
            facts: { from: 'comprehension' },
          });
        }
      } else if (t.t === 'ident' && /^(?:[fF]|[rR][fF]|[fF][rR])$/.test(t.v) && toks[i + 1]?.t === 'str' && toks[i + 1].s === t.e) {
        ctx.report(rule, {
          s: t.s, e: toks[i + 1].e,
          message: 'An f-string is Python. GDScript formats with `%`: `"score: %d" % score`, or `"{x}".format({"x": x})`.',
          fix: { tier: 'review', note: 'Use "%s" % value, or "{name}".format({"name": value}).' },
          facts: { from: 'f-string' },
        });
      }
    }
  },
});
