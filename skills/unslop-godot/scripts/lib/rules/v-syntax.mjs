// V002 (Godot 3 keyword syntax), V020 (syntax newer than the project's Godot)
// and A007 (annotation that does not exist).

import { reportMissing } from './beyond.mjs';
import { annotationSuggestions } from './hints.mjs';
import { defineRule } from './registry.mjs';
import { classDocsUrl, tokenGroup, tokenIndexAt } from './util.mjs';

const tick = (s) => `\`${s}\``;

const LEGACY_RPC = new Set(['remote', 'master', 'puppet', 'remotesync', 'mastersync', 'puppetsync', 'sync', 'slave']);

function indentOf(file, offset) {
  const line = file.position(offset).line;
  const text = file.lineText(line);
  return /^[ \t]*/.exec(text)[0];
}

const isNumberTok = (t) => t.t === 'num';
const numberArgs = (args) => args.every((a) => (a.length === 1 && isNumberTok(a[0])) || (a.length === 2 && a[0].v === '-' && isNumberTok(a[1])));
const stringArgs = (args) => args.every((a) => a.length === 1 && a[0].t === 'str');

/** Translate Godot 3's export(...) hint into a Godot 4 annotation, or null when it is not a simple form. */
function exportAnnotation(file, args) {
  const text = (a) => file.src.slice(a[0].s, a[a.length - 1].e);
  if (!args.length) return { annotation: '@export', type: null };
  const first = args[0];
  const typeName = first.length === 1 && first[0].t === 'ident' ? first[0].v : null;
  if (!typeName) return null;
  const rest = args.slice(1);
  if (!rest.length) return { annotation: '@export', type: typeName };
  const word = rest[0].length === 1 && rest[0][0].t === 'ident' ? rest[0][0].v : null;
  const tail = rest.slice(1);
  if (typeName === 'Array' && word && !tail.length && !/^[A-Z][A-Z_0-9]*$/.test(word)) return { annotation: '@export', type: `Array[${word}]` }; // export(Array, String): the element type
  if ((typeName === 'int' || typeName === 'float') && numberArgs(rest)) {
    return { annotation: `@export_range(${rest.map(text).join(', ')})`, type: typeName };
  }
  if (stringArgs(rest) && (typeName === 'int' || typeName === 'String')) {
    return { annotation: `@export_enum(${rest.map(text).join(', ')})`, type: typeName };
  }
  switch (word) {
    case 'FILE': return { annotation: tail.length && stringArgs(tail) ? `@export_file(${tail.map(text).join(', ')})` : '@export_file', type: typeName };
    case 'GLOBAL_FILE': return { annotation: tail.length && stringArgs(tail) ? `@export_global_file(${tail.map(text).join(', ')})` : '@export_global_file', type: typeName };
    case 'DIR': return { annotation: '@export_dir', type: typeName };
    case 'GLOBAL_DIR': return { annotation: '@export_global_dir', type: typeName };
    case 'MULTILINE': return { annotation: '@export_multiline', type: typeName };
    case 'RGB': return { annotation: '@export_color_no_alpha', type: typeName };
    case 'EASE': return { annotation: '@export_exp_easing', type: typeName };
    case 'FLAGS':
      if (tail.length && stringArgs(tail)) return { annotation: `@export_flags(${tail.map(text).join(', ')})`, type: typeName };
      return null;
    case 'LAYERS_2D_PHYSICS': return { annotation: '@export_flags_2d_physics', type: typeName };
    case 'LAYERS_2D_RENDER': return { annotation: '@export_flags_2d_render', type: typeName };
    case 'LAYERS_2D_NAVIGATION': return { annotation: '@export_flags_2d_navigation', type: typeName };
    case 'LAYERS_3D_PHYSICS': return { annotation: '@export_flags_3d_physics', type: typeName };
    case 'LAYERS_3D_RENDER': return { annotation: '@export_flags_3d_render', type: typeName };
    case 'LAYERS_3D_NAVIGATION': return { annotation: '@export_flags_3d_navigation', type: typeName };
    default: return null;
  }
}

defineRule({
  id: 'V002',
  family: 'V',
  title: 'Godot 3 keyword syntax',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: 'export, onready, tool, setget, yield, class_name with an icon, and remote/puppet keywords: syntax Godot 4 replaced with annotations, property blocks and await.',
  why: 'Godot 4 does not parse these keywords at all, so the whole script fails to load. Each one has a direct 4.x form.',
  check(ctx, rule) {
    const { file } = ctx;

    // export / onready / remote ... var, setget
    for (const u of ctx.nodes('Unparsed')) {
      if (u._p?.type !== 'Script' && u._p?.type !== 'ClassDecl' && !u.legacy && !u.tokens.some((t) => t.t === 'ident' && t.v === 'setget')) continue;
      const toks = u.tokens;
      if (u.legacy) {
        const word = u.legacy;
        const first = toks[0];
        if (word === 'onready') {
          ctx.report(rule, {
            s: first.s, e: first.e,
            message: '`onready` is Godot 3 syntax; Godot 4 writes it `@onready`.',
            fix: { tier: 'auto', note: 'Add the @ before onready.', edits: [{ s: first.s, e: first.s, text: '@' }] },
            facts: { from: 'onready', to: '@onready' },
          });
        } else if (word === 'export') {
          reportExport(ctx, rule, u);
        } else if (LEGACY_RPC.has(word) && toks.some((t) => t.t === 'kw' && t.v === 'var')) {
          ctx.report(rule, {
            s: first.s, e: first.e,
            message: `\`${word} var\` is Godot 3 networking syntax; Godot 4 has no remote variables.`,
            fix: { tier: 'review', note: 'Remove the keyword and replicate the variable with a `MultiplayerSynchronizer`. `set_multiplayer_authority()` says which peer owns it.' },
            facts: { from: `${word} var`, to: 'MultiplayerSynchronizer' },
          });
        } else if (LEGACY_RPC.has(word)) {
          ctx.report(rule, {
            s: first.s, e: first.e,
            message: `\`${word}\` is Godot 3 networking syntax; Godot 4 uses the @rpc annotation (for example @rpc("any_peer")).`,
            fix: { tier: 'review', note: 'Replace the keyword with @rpc(...). `remote` is `@rpc("any_peer")` and `puppet` is `@rpc("authority")`; the sync forms (`remotesync`, `puppetsync`, `sync`) also take `"call_local"`. A `master` function runs on the authority only: use `@rpc("any_peer")` and call it with `rpc_id(get_multiplayer_authority())`.' },
            facts: { from: word, to: '@rpc' },
          });
        }
      }
      const sg = toks.findIndex((t) => t.t === 'ident' && t.v === 'setget');
      if (sg !== -1) reportSetget(ctx, rule, u, sg);
    }

    // `tool` on its own line
    for (const stmt of ctx.nodes('ExprStmt')) {
      const e = stmt.expr;
      if (e.type !== 'Name' || e.name !== 'tool' || stmt._p?.type !== 'Script') continue;
      ctx.report(rule, {
        s: e.s, e: e.e,
        message: '`tool` is Godot 3 syntax; Godot 4 writes it `@tool`.',
        fix: { tier: 'auto', note: 'Add the @ before tool.', edits: [{ s: e.s, e: e.s, text: '@' }] },
        facts: { from: 'tool', to: '@tool' },
      });
    }

    // class_name Foo, "icon.png"
    for (const n of ctx.nodes('ClassNameDecl')) {
      if (!n.legacyIconTok) continue;
      const tok = n.legacyIconTok;
      ctx.report(rule, {
        s: n.s, e: tok.e,
        message: '`class_name Foo, "icon"` is Godot 3 syntax; Godot 4 puts the icon in an @icon annotation above the class.',
        fix: {
          tier: 'auto',
          note: 'Move the icon into @icon("...").',
          edits: [
            { s: n.s, e: n.s, text: `@icon(${file.src.slice(tok.s, tok.e)})\n` },
            { s: n.nameTok.e, e: tok.e, text: '' },
          ],
        },
        facts: { from: 'class_name with icon', to: '@icon' },
      });
    }

    // yield(...)
    for (const call of ctx.nodes('Call')) {
      const c = call.callee;
      if (c.type !== 'Name' || c.name !== 'yield' || c._ref?.kind !== 'unknown') continue;
      const recipe = yieldRecipe(ctx, call);
      ctx.report(rule, {
        s: c.s, e: c.e,
        message: recipe.message ?? '`yield(object, "signal")` is Godot 3; Godot 4 writes `await object.signal`.',
        fix: { tier: 'review', note: recipe.note, edits: recipe.edits },
        facts: { from: 'yield', to: 'await' },
      });
    }
  },
});

const isTreeCall = (node) => node.type === 'Call' && node.callee.type === 'Name' && node.callee.name === 'get_tree' && node.args.length === 0;

/**
 * The Godot 4 line for a Godot 3 `yield(object, "signal")`: `await object.signal`. The signal is
 * checked against the engine's own list when the code says what the object is (the tree), because
 * a name the object does not have would become a line that fails in Godot 4 as it did in Godot 3.
 * Then there is no edit, only the two real ways to wait.
 */
function yieldRecipe(ctx, call) {
  const [obj, sig] = call.args;
  if (call.args.length !== 2 || sig.type !== 'Literal' || sig.kind !== 'string' || !/^[A-Za-z_]\w*$/.test(sig.value ?? '')) return { note: 'Godot 4 waits with `await signal`.' };
  const name = { idle_frame: 'process_frame' }[sig.value] ?? sig.value;
  if (isTreeCall(obj) && !ctx.facts.resolve('SceneTree', name, { kinds: ['signal'] })) {
    return {
      message: `\`yield(get_tree(), "${sig.value}")\` is Godot 3 syntax, and the scene tree has no signal called \`${sig.value}\`, so it never worked.`,
      note: 'Say which wait you meant. One frame: `await get_tree().process_frame` (or `physics_frame` for the next physics tick). A time: `await get_tree().create_timer(1.0).timeout`, with your number of seconds.',
    };
  }
  const text = `await ${ctx.text(obj)}.${name}`;
  return { note: `Replace with \`${text}\`.`, edits: [{ s: call.s, e: call.e, text }] };
}

function reportExport(ctx, rule, u) {
  const { file } = ctx;
  const toks = u.tokens;
  const first = toks[0];
  let k = 1;
  let args = [];
  if (toks[k] && toks[k].v === '(') {
    const g = tokenGroup(toks, k);
    if (!g) {
      ctx.report(rule, { s: first.s, e: first.e, message: '`export(...)` is Godot 3 syntax; Godot 4 uses @export annotations.', fix: { tier: 'review', note: 'Use @export, @export_range, @export_enum, @export_file ...' } });
      return;
    }
    args = g.args;
    k = g.close + 1;
  }
  const varIdx = toks.findIndex((t, i) => i >= k && t.t === 'kw' && t.v === 'var');
  const nameTok = varIdx === -1 ? null : toks[varIdx + 1];
  const conv = exportAnnotation(file, args);
  if (!conv || varIdx === -1 || !nameTok) {
    ctx.report(rule, {
      s: first.s, e: first.e,
      message: '`export(...)` is Godot 3 syntax; Godot 4 uses @export annotations (for example @export_range, @export_enum, @export_file).',
      fix: { tier: 'review', note: 'Rewrite as the matching @export_* annotation and put the type on the variable.' },
      facts: { from: 'export', to: '@export' },
    });
    return;
  }
  const after = toks[varIdx + 2];
  const typed = after && after.t === 'op' && (after.v === ':' || after.v === ':=');
  const edits = [{ s: first.s, e: toks[varIdx].s, text: `${conv.annotation} ` }];
  if (conv.type && !typed) edits.push({ s: nameTok.e, e: nameTok.e, text: `: ${conv.type}` });
  const simple = args.length === 0 || conv.annotation === '@export';
  ctx.report(rule, {
    s: first.s, e: first.e,
    message: `\`export${args.length ? '(...)' : ''}\` is Godot 3 syntax; Godot 4 writes ${tick(conv.annotation)}${conv.type && !typed ? ` and puts the type on the variable (${tick(`${nameTok.v}: ${conv.type}`)})` : ''}.`,
    fix: { tier: simple ? 'auto' : 'review', note: `Use ${conv.annotation}.`, edits },
    facts: { from: 'export', to: conv.annotation },
  });
}

function reportSetget(ctx, rule, u, sg) {
  const { file } = ctx;
  const toks = u.tokens;
  const sgTok = toks[sg];
  const rest = toks.slice(sg + 1);
  // setget set_x, get_x   |   setget set_x   |   setget , get_x
  let setter = null;
  let getter = null;
  if (rest[0] && rest[0].t === 'ident' && !(rest[0].v === ',')) {
    setter = rest[0].v;
    if (rest[1] && rest[1].v === ',' && rest[2] && rest[2].t === 'ident') getter = rest[2].v;
  } else if (rest[0] && rest[0].v === ',' && rest[1] && rest[1].t === 'ident') {
    getter = rest[1].v;
  }
  const last = toks[toks.length - 1];
  const varTok = toks.find((t) => t.t === 'kw' && t.v === 'var');
  let edits;
  if ((setter || getter) && varTok && u.tokens.every((t) => t.l === sgTok.l || t.l === varTok.l)) {
    const base = indentOf(file, varTok.s);
    const unit = file.ast.indent.usesTabs && !file.ast.indent.usesSpaces ? '\t' : file.ast.indent.char === ' ' ? '    ' : '\t';
    const lines = [];
    if (setter) lines.push(`${base}${unit}set = ${setter}`);
    if (getter) lines.push(`${base}${unit}get = ${getter}`);
    // the colon sits right after the initializer, so the space before `setget` goes too
    const spaces = /[ \t]*$/.exec(file.src.slice(0, sgTok.s))[0].length;
    edits = [{ s: sgTok.s - spaces, e: last.e, text: `:\n${lines.join('\n')}` }];
  }
  ctx.report(rule, {
    s: sgTok.s, e: sgTok.e,
    message: '`setget` is Godot 3 syntax; Godot 4 declares setters and getters in the variable block (`set = name` / `get = name`).',
    fix: { tier: 'review', note: 'Move the setter and getter into the variable declaration.', edits },
    facts: { from: 'setget', to: 'set = / get =' },
  });
}

// ---------------------------------------------------------------------------
// V020

/** Language syntax that older versions cannot parse: the first minor version that can, and what it looks like. */
export const SYNTAX_SINCE = {
  staticVar: { since: [4, 1], name: '`static var`', example: 'static var counter = 0' },
  typedFor: { since: [4, 2], name: 'typed loop variable', example: 'for x: int in numbers:' },
  matchGuard: { since: [4, 2], name: '`match` guard', example: 'x when x > 0:' },
  typedDictionary: { since: [4, 4], name: 'typed dictionary', example: 'var scores: Dictionary[String, int]' },
  variadic: { since: [4, 5], name: 'variadic parameter', example: 'func log_all(...args):' },
};

defineRule({
  id: 'V020',
  family: 'V',
  title: 'GDScript syntax newer than the project\'s Godot version',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'The script uses language syntax (typed dictionaries, typed loop variables, static variables, match guards, variadic parameters) or an annotation that the project\'s Godot version does not have.',
  why: 'The project runs an older Godot than the syntax needs, so it fails to parse in that version even though it works in a newer editor.',
  check(ctx, rule) {
    const { facts, ast } = ctx;
    const target = facts.target.label;
    const minor = facts.target.minor.split('.').map(Number);
    const since = (feature) => SYNTAX_SINCE[feature].since.join('.');
    const lacks = (feature) => {
      const [maj, min] = SYNTAX_SINCE[feature].since;
      return !(minor[0] > maj || (minor[0] === maj && minor[1] >= min));
    };
    const docs = ['tutorials/scripting/gdscript/gdscript_basics.html'].map((p) => `https://docs.godotengine.org/en/${facts.target.minor}/${p}`);

    for (const t of ctx.nodes('TypeRef')) {
      if (t.name === 'Dictionary' && t.args.length && lacks('typedDictionary')) {
        ctx.report(rule, {
          s: t.s, e: t.e,
          message: `Typed dictionaries (\`Dictionary[K, V]\`) need Godot ${since('typedDictionary')}; this project targets ${target}.`,
          fix: { tier: 'auto', note: 'Use a plain Dictionary.', edits: [{ s: t.s + 'Dictionary'.length, e: t.e, text: '' }] },
          facts: { feature: 'typed dictionary', since: since('typedDictionary'), target }, docs,
        });
      }
    }
    for (const f of ctx.nodes('For')) {
      if (f.varType && lacks('typedFor')) {
        ctx.report(rule, {
          s: f.varTok.s, e: f.varType.e,
          message: `A typed loop variable (\`for x: T in ...\`) needs Godot ${since('typedFor')}; this project targets ${target}.`,
          fix: { tier: 'auto', note: 'Drop the type from the loop variable; declare a typed local inside the loop if you need one.', edits: [{ s: f.varTok.e, e: f.varType.e, text: '' }] },
          facts: { feature: 'typed for-loop variable', since: since('typedFor'), target }, docs,
        });
      }
    }
    for (const v of ctx.nodes('VarDecl')) {
      if (v.isStatic && !v.isConst && lacks('staticVar')) {
        ctx.report(rule, {
          s: v.nameTok.s, e: v.nameTok.e,
          message: `\`static var\` needs Godot ${since('staticVar')}; this project targets ${target}.`,
          fix: { tier: 'manual', note: 'Use an autoload, or a constant/Resource holding the shared state.' },
          facts: { feature: 'static var', since: since('staticVar'), target }, docs,
        });
      }
    }
    for (const p of ctx.nodes('Param')) {
      if (p.rest && lacks('variadic')) {
        ctx.report(rule, {
          s: p.s, e: p.e,
          message: `Variadic parameters (\`...args\`) need Godot ${since('variadic')}; this project targets ${target}.`,
          fix: { tier: 'manual', note: 'Take an Array parameter instead.' },
          facts: { feature: 'variadic parameter', since: since('variadic'), target }, docs,
        });
      }
    }
    for (const c of ctx.nodes('Case')) {
      if (c.guard && lacks('matchGuard')) {
        ctx.report(rule, {
          s: guardStart(ast, c), e: c.guard.e,
          message: `\`match\` guards (\`pattern when condition:\`) need Godot ${since('matchGuard')}; this project targets ${target}.`,
          fix: { tier: 'manual', note: 'Test the condition with an if inside the case body.' },
          facts: { feature: 'match guard', since: since('matchGuard'), target }, docs,
        });
      }
    }

    // annotations: facts know which version added each one
    const annotations = [];
    for (const n of ctx.nodes('Annotation')) annotations.push(n);
    for (const a of annotations) {
      const name = a.name;
      if (facts.annotation(name)) continue;
      const h = facts.history(`@GDScript.${name}`);
      if (!h.known || h.firstIndex <= facts.index) continue;
      const since = facts.versionLabel(h.firstIndex);
      ctx.report(rule, {
        s: a.s, e: a.s + name.length,
        message: `${tick(name)} was added in Godot ${since}; this project targets ${target}.`,
        fix: { tier: 'manual', note: 'Use an older equivalent, or raise the project\'s Godot version.' },
        facts: { symbol: `@GDScript.${name}`, addedIn: since, target },
        docs: [classDocsUrl(since, 'GDScript')],
      });
    }
  },
});

/** A match guard is reported from its `when` keyword. */
function guardStart(ast, c) {
  const before = ast.tokens[tokenIndexAt(ast, c.guard.s) - 1];
  return before?.v === 'when' ? before.s : c.guard.s;
}

// ---------------------------------------------------------------------------
// A007

const PYTHON_DECORATORS = new Set(['@staticmethod', '@classmethod', '@property', '@dataclass', '@abstractmethod', '@override', '@Override', '@overload']);

defineRule({
  id: 'A007',
  family: 'A',
  title: 'Unknown annotation',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'An @annotation that Godot has in no version: an invented export or a decorator from another language.',
  why: 'Godot stops parsing the script at an annotation it does not know ("Unknown annotation").',
  check(ctx, rule) {
    const { facts } = ctx;
    for (const a of ctx.nodes('Annotation')) {
      const name = a.name;
      if (facts.annotation(name)) continue;
      const h = facts.history(`@GDScript.${name}`);
      if (h.known) continue; // V020 reports it
      if (PYTHON_DECORATORS.has(name)) continue; // A003 reports it
      const near = annotationSuggestions(facts, name);
      reportMissing(ctx, rule, {
        s: a.s, e: a.s + name.length,
        message: `${tick(name)} is not a Godot annotation in any version.${near.length ? ` Did you mean ${near.map(tick).join(', ')}?` : ''}`,
        fix: { tier: 'review', note: near.length ? `Did you mean ${near.map(tick).join(', ')}?` : 'Check the list of annotations in the GDScript reference.' },
        facts: { symbol: name, suggestions: near },
        docs: [`https://docs.godotengine.org/en/${facts.target.minor}/classes/class_%40gdscript.html`],
      });
    }
  },
});
