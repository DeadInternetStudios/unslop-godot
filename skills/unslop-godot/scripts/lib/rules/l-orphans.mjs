// L001: a child taken out of the tree and never freed.
//
// `remove_child()` only takes the node out of the tree. The class reference says it plainly: "The
// node is NOT deleted and must be deleted manually." A removed node nobody frees stays in memory
// with all its children (an orphan node; the engine counts them in
// `Performance.OBJECT_ORPHAN_NODE_COUNT`), once per call. Measured on 4.2.2 and 4.7.2: remove_child
// alone leaves the node an orphan, `queue_free()` or `free()` afterwards clears it, adding it to
// a tree again does too, and a node that is merely kept in an array is still an orphan.
//
// The usual mistake is "clearing" a container by removing each of its children. The rule only
// speaks when the node can no longer be reached after the call: it came out of the tree itself
// (`get_children()`, `get_child()`, a group) and the function does nothing else with it.

import { walk } from '../gdscript/parser.mjs';
import { defineRule } from './registry.mjs';
import { backtick, calleeOf, classDocsUrl, eolOf, freshLocal, indentAt, ownLines } from './util.mjs';

/** Calls whose result is a node (or nodes) that the tree alone holds. */
const TREE_NODES = new Set(['get_child', 'get_children', 'find_children', 'get_nodes_in_group']);

/** Calls that hand back some of the same nodes: `get_children().filter(...)`. */
const SAME_NODES = new Set(['filter', 'slice', 'duplicate']);

/** Reading a node says nothing about what becomes of it: `child.name`, `child.get_path()`, `child == other`. */
const READS = /^(?:get_[a-z_0-9]+|is_[a-z_0-9]+|has_[a-z_0-9]+)$/;

/** True for a call that gets nodes out of the tree: `get_children()`, `$A.get_child(0)`, `get_tree().get_nodes_in_group("x")`. */
function isTreeCall(ctx, e, model) {
  if (e?.type !== 'Call') return false;
  const c = calleeOf(e);
  if (!c.name) return false;
  if (!c.recv || c.recv.type === 'Self') {
    if (!TREE_NODES.has(c.name)) return false;
    const member = ctx.resolver.lookupMember(model, c.name);
    return member.source !== 'script'; // a function of the script with that name is its own
  }
  if (TREE_NODES.has(c.name)) return true;
  return SAME_NODES.has(c.name) && isTreeNodes(ctx, c.recv, model, null);
}

/** True when `e` is nodes the tree alone holds, or a local that was set from them. */
function isTreeNodes(ctx, e, model, depth = 0) {
  if (isTreeCall(ctx, e, model)) return true;
  if (e?.type === 'Index') return isTreeNodes(ctx, e.obj, model, depth);
  if (e?.type === 'Name' && depth === 0) {
    const found = declarationFor(e, e.name);
    return found?.decl.type === 'VarDecl' && !!found.decl.init && isTreeNodes(ctx, found.decl.init, model, 1);
  }
  return false;
}

/**
 * The declaration of the local `name` that `node` sees, and where in the source it is in scope:
 * `{ decl, from, to }`. The nearest loop variable or earlier `var` of that name in an enclosing
 * block, else a parameter of the function; null when there is none.
 */
function declarationFor(node, name) {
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

/** Every use of the name `name` in `fn` between two offsets, as the `Name` nodes. */
function usesOf(ctx, fn, name, from, to) {
  return ctx.nodes('Name').filter((n) => n._fn === fn && n.name === name && n.s >= from && n.e <= to);
}

/** True when this use of the node only looks at it: reads a property, calls a getter, compares, prints. */
function onlyLooks(use, removeCalls) {
  const p = use._p;
  if (!p) return false;
  if (p.type === 'Call' && p.args.includes(use)) {
    if (removeCalls.has(p)) return true;
    const name = p.callee.type === 'Name' ? p.callee.name : null;
    return name === 'is_instance_valid' || name === 'print' || name === 'prints' || name === 'str';
  }
  if (p.type === 'Attr' && p.obj === use) {
    const outer = p._p;
    if (outer?.type === 'Call' && outer.callee === p) return READS.test(p.name);
    return !(outer?.type === 'Assign' && outer.target === p); // reading a property, not setting it
  }
  return p.type === 'Binary' && (p.op === '==' || p.op === '!=');
}

defineRule({
  id: 'L001',
  family: 'L',
  title: 'Child removed from the tree and never freed',
  severity: 'warning',
  confidence: 'medium',
  tier: 'review',
  summary: '`for child in get_children(): remove_child(child)` takes the nodes out of the tree but never frees them: each stays in memory as an orphan.',
  why: 'remove_child() only detaches a node: it is not deleted ("must be deleted manually", says the class reference), so a removed node nobody frees stays in memory with all its children, once per call. Clearing a container this way leaks every child. queue_free() takes the node out of the tree and frees it; keep remove_child() when the node is added to another parent afterwards, and call queue_free() on it when it is not.',
  check(ctx, rule) {
    if (!ctx.model || ctx.project.config.isGodot3) return;
    // Every remove_child(x) of a function with x, so one use that is a remove_child does not count as a use that keeps x.
    const removals = new Map();
    for (const call of ctx.nodes('Call')) {
      const c = calleeOf(call);
      if (c.name !== 'remove_child' || call.args.length !== 1 || !call._fn || call._lambda) continue;
      if (!removals.has(call._fn)) removals.set(call._fn, []);
      removals.get(call._fn).push(call);
    }
    for (const [fn, calls] of removals) {
      const all = new Set(calls);
      for (const call of calls) {
        const c = calleeOf(call);
        const model = call._cls ?? ctx.model;
        if ((!c.recv || c.recv.type === 'Self') && ctx.resolver.lookupMember(model, 'remove_child').source === 'script') continue; // the script's own function
        const arg = call.args[0];
        const stmt = call._p;
        const standalone = stmt?.type === 'ExprStmt' && stmt.expr === call && !!ownLines(ctx, stmt.s, stmt.e);

        let leak = null;
        if (arg.type === 'Call' && isTreeCall(ctx, arg, model) && calleeOf(arg).name === 'get_child') {
          leak = { kind: 'direct' };
        } else if (arg.type === 'Name') {
          const found = declarationFor(arg, arg.name);
          const { decl } = found ?? {};
          const fromTree = decl?.type === 'For' ? isTreeNodes(ctx, decl.iter, model) : decl?.type === 'VarDecl' ? !!decl.init && isTreeNodes(ctx, decl.init, model, 1) : false;
          if (fromTree && usesOf(ctx, fn, arg.name, found.from, found.to).every((use) => onlyLooks(use, all))) leak = { kind: 'local', name: arg.name };
        }
        if (!leak) continue;

        const shown = ctx.text(call);
        const what = leak.kind === 'direct'
          ? `${backtick(shown)} takes the child out of the tree and leaves nothing that points at it, so it can never be freed or added again`
          : `${backtick(shown)} takes ${backtick(leak.name)} out of the tree, and this function neither frees it nor adds it anywhere`;
        const message = `${what}. Godot does not delete a removed node: it stays in memory with all its children, every time this runs.`;

        let edits;
        if (standalone) {
          const indent = indentAt(ctx.file, stmt.s);
          const eol = eolOf(ctx.file);
          if (leak.kind === 'local') {
            const { e: lineEnd } = ownLines(ctx, stmt.s, stmt.e);
            const line = `${indent}${leak.name}.queue_free()`;
            edits = [{ s: lineEnd, e: lineEnd, text: ctx.file.src[lineEnd - 1] === '\n' ? `${line}${eol}` : `${eol}${line}` }];
          } else {
            const name = freshLocal(ctx, fn, ['removed', 'child']);
            const before = ctx.file.src.slice(call.s, arg.s);
            const after = ctx.file.src.slice(arg.e, call.e);
            edits = [{ s: stmt.s, e: stmt.e, text: `var ${name} = ${ctx.text(arg)}${eol}${indent}${before}${name}${after}${eol}${indent}${name}.queue_free()` }];
          }
        }
        ctx.report(rule, {
          s: c.nameTok.s, e: call.e,
          confidence: leak.kind === 'direct' ? 'high' : 'medium',
          message,
          fix: edits
            ? { tier: 'review', note: 'Free the node right after it is removed: `queue_free()` deletes it at the end of the frame. The removal stays, so the container is empty at once. If the node is meant to be added somewhere later, keep it in a variable and do not free it.', edits }
            : { tier: 'manual', note: 'Call `queue_free()` on the node after `remove_child()` (or instead of it, when nothing needs the container to be empty before the end of the frame).' },
          facts: { kind: leak.kind },
          docs: [classDocsUrl(ctx.target, 'Node', 'class-node-method-remove-child')],
        });
      }
    }
  },
});
