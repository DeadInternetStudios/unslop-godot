// T003: a member variable that asks the scene tree for a node in its initializer, without
// @onready. T004: @onready and @export on the same variable.

import { walk } from '../gdscript/parser.mjs';
import { defineRule } from './registry.mjs';
import { backtick, docsUrl, tokenIndexAt } from './util.mjs';

const TREE_CALLS = new Set(['get_node', 'get_node_or_null', 'find_child', 'get_parent', 'get_tree']);
const ONREADY_DOCS = 'tutorials/scripting/gdscript/gdscript_basics.html#onready-annotation';

const hasAnnotation = (v, test) => v.annotations.some((a) => test(a.name));
const isExport = (name) => name.startsWith('@export');

/** What the initializer asks the scene tree for: `$Sprite2D`, `%Hud`, `get_node("A")`, `get_parent()`. Null when it asks for nothing. */
function treeLookup(ctx, init) {
  let found = null;
  walk(init, (n) => {
    if (found || n.type === 'Lambda') return false; // a lambda body runs later
    if (n.type === 'NodePath' || n.type === 'Unique') {
      found = { node: n, text: ctx.text(n), kind: 'path' };
      return false;
    }
    if (n.type === 'Call') {
      const c = n.callee;
      const name = c.type === 'Name' ? c.name : c.type === 'Attr' && c.obj.type === 'Self' ? c.name : null;
      if (name && TREE_CALLS.has(name)) {
        found = { node: n, text: `${name}()`, kind: name === 'get_parent' ? 'parent' : name === 'get_tree' ? 'tree' : 'path' };
        return false;
      }
    }
    return undefined;
  });
  return found;
}

/** An annotation Godot has in no version (`@onload`): A007 speaks for it, and its fix may turn it into `@onready`. */
const hasUnknownAnnotation = (ctx, v) => v.annotations.some((a) => !ctx.facts.annotation(a.name) && !ctx.facts.history(`@GDScript.${a.name}`).known);

/** A class-level `var` (not const, not static) with an initializer. */
const isMemberVar = (v) => v.type === 'VarDecl' && !v.local && !v._fn && !v.isConst && !v.isStatic && !!v.init;

/** Can this script be a Node? Unknown bases count as nodes: `$` only makes sense there. */
function mayBeNode(ctx, v) {
  const chain = ctx.resolver.chain(v._cls ?? ctx.model);
  if (!chain.complete || !chain.native) return !chain.complete;
  return ctx.facts.isSubclassOf(chain.native, 'Node');
}

const MISSING = {
  path: (who, what) => `${backtick(who)} is set from ${backtick(what)} when the script is created. The node is not in the scene tree yet, and its children do not exist, so the lookup finds nothing: ${backtick(who)} stays \`null\` and the first line that uses it fails.`,
  parent: (who) => `${backtick(who)} is set from \`get_parent()\` when the script is created, before the node has a parent, so it stays \`null\`.`,
  tree: (who) => `${backtick(who)} is set from \`get_tree()\` when the script is created, before the node is in a scene tree. \`get_tree()\` gives \`null\` there and prints an error.`,
};

defineRule({
  id: 'T003',
  family: 'T',
  title: 'Node looked up before it is in the scene tree',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: '`var label = $Label`, `var timer: Timer = get_node("Timer")` or `var parent = get_parent()` at the top of a script, without `@onready`.',
  why: 'A member variable\'s initializer runs when the script instance is created. At that moment the node is not in the scene tree and its children do not exist, so `$Path`, `get_node()`, `get_parent()` and `get_tree()` find nothing: the variable is `null`, and the first line that uses it fails with "Invalid access to property or key on a base object of type \'null instance\'". `@onready` moves the initializer to just before `_ready()`, when the tree is built.',
  check(ctx, rule) {
    for (const v of ctx.nodes('VarDecl')) {
      if (!isMemberVar(v) || hasAnnotation(v, (n) => n === '@onready') || hasUnknownAnnotation(ctx, v)) continue;
      const hit = treeLookup(ctx, v.init);
      if (!hit || !mayBeNode(ctx, v)) continue;
      const exported = hasAnnotation(v, isExport);
      const before = ctx.text({ s: v.s, e: v.nameTok.s });
      const keyword = /\bvar\s+$/.exec(before);
      const at = keyword ? v.s + keyword.index : null;
      ctx.report(rule, {
        s: v.nameTok.s, e: v.nameTok.e,
        message: MISSING[hit.kind](v.name, hit.text),
        fix: exported || at === null
          ? { tier: 'review', note: `Drop \`@export\` and write \`@onready var ${v.name} ...\`, or keep \`@export\`, remove the initializer and assign the node in the inspector. \`@onready\` and \`@export\` together make \`@onready\` win (T004).` }
          : { tier: 'auto', note: 'Write `@onready` before `var`, so the variable is set just before `_ready()`.', edits: [{ s: at, e: at, text: '@onready ' }] },
        facts: { variable: v.name, lookup: hit.text },
        docs: [docsUrl(ctx.target, ONREADY_DOCS)],
      });
    }
  },
});

// ---------------------------------------------------------------------------

/** The range to delete so that annotation `ann` is gone and the declaration still reads well. */
function removalRange(ctx, ann) {
  const { ast } = ctx;
  const line = ctx.file.position(ann.s).line;
  const lineStart = ast.lineStarts[line - 1];
  const lineEnd = ast.lineStarts[line] ?? ctx.file.src.length;
  const after = ctx.file.src.slice(ann.e, lineEnd);
  if (/^\s*$/.test(after) && /^\s*$/.test(ctx.file.src.slice(lineStart, ann.s))) return { s: lineStart, e: lineEnd }; // the annotation has a line of its own
  const next = ast.tokens[tokenIndexAt(ast, ann.e)];
  return { s: ann.s, e: next && next.s > ann.e ? next.s : ann.e };
}

defineRule({
  id: 'T004',
  family: 'T',
  title: '@onready and @export on one variable',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  summary: '`@export @onready var speed = 5`: the inspector sets the value, and `@onready` sets the default again just before `_ready()`.',
  why: 'An exported variable gets the value from the scene file when the scene loads. `@onready` runs its initializer later, just before `_ready()`, and replaces what the inspector set. The export does nothing, and Godot says so with the warning ONREADY_WITH_EXPORT. A node reference does not need `@export` (it is found in the tree), and a setting for the inspector does not need `@onready`.',
  check(ctx, rule) {
    for (const v of ctx.nodes('VarDecl')) {
      if (v.local) continue;
      const onready = v.annotations.find((a) => a.name === '@onready');
      const exported = v.annotations.find((a) => isExport(a.name));
      if (!onready || !exported) continue;
      const lookup = v.init ? treeLookup(ctx, v.init) : null;
      const drop = lookup ? exported : onready;
      const range = removalRange(ctx, drop);
      ctx.report(rule, {
        s: onready.s, e: onready.e,
        message: lookup
          ? `\`${v.name}\` is both \`${exported.name}\` and \`@onready\`. It is a node reference, so \`@onready\` fills it just before \`_ready()\` and the inspector value is thrown away.`
          : `\`${v.name}\` is both \`${exported.name}\` and \`@onready\`. \`@onready\` sets the default again just before \`_ready()\` and overwrites what the inspector set.`,
        fix: {
          tier: 'review',
          note: lookup ? `Remove \`${exported.name}\`: the node is found in the tree, nobody needs to assign it in the inspector.` : 'Remove `@onready`: the value comes from the inspector, and the initializer is only the default.',
          edits: [{ s: range.s, e: range.e, text: '' }],
        },
        facts: { variable: v.name, keep: lookup ? '@onready' : exported.name },
        docs: [docsUrl(ctx.target, ONREADY_DOCS)],
      });
    }
  },
});
