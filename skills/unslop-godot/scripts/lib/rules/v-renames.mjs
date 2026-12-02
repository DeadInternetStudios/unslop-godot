// V001, V003, V004, V006: Godot 3 names, from the engine's own project
// converter tables (facts/renames_3to4.json), applied only where the name is
// really not a Godot 4 name: not declared by the project, not a member of
// the receiver's class at the target version, and with a replacement that
// exists at that version.

import { adviceFor } from './godot3-advice.mjs';
import { defineRule } from './registry.mjs';
import { loadRenames, replacementExists } from './renames-data.mjs';
import { EXTRA } from './renames-extra.mjs';
import { calleeOf, receiverOf } from './util.mjs';

const SOURCE = "the engine's own Godot 3 to 4 project converter";

function declaredInProject(ctx, name) {
  const { project, resolver, model } = ctx;
  return project.classNames.has(name) || project.autoloads.has(name) || project.declared.has(name) || !!resolver.findClassModel(name, model);
}

/** The engine class a bare call or attribute is looked up on, or null when it is not certain. */
function receiverInfo(ctx, node) {
  const { resolver } = ctx;
  if (node.type === 'Name') {
    const chain = resolver.chain(ctx.model);
    return { kind: 'self', cls: chain.native, complete: chain.complete, weak: false };
  }
  const recv = node._recv;
  if (!recv) return { kind: 'unknown', cls: null };
  if (recv.k === 'inst' || recv.k === 'class') {
    if (recv.model) {
      const chain = resolver.chain(recv.model);
      return { kind: 'script', model: recv.model, cls: chain.native, complete: chain.complete, weak: !!recv.weak };
    }
    return { kind: recv.k, cls: recv.name, complete: true, weak: !!recv.weak, open: !!recv.open };
  }
  if (recv.k === 'script') {
    const chain = resolver.chain(recv.model);
    return { kind: 'script', model: recv.model, cls: chain.native, complete: chain.complete, weak: false };
  }
  return { kind: 'unknown', cls: null };
}

function existsOnClass(ctx, info, name) {
  if (info.kind === 'script' && info.model) {
    const hit = ctx.resolver.lookupMember(info.model, name);
    return !!hit.kind;
  }
  if (!info.cls) return false;
  return !!ctx.facts.resolve(info.cls, name) || (info.kind === 'self' && !!ctx.facts.resolveGlobal(name));
}

const tick = (s) => `\`${s}\``;

// ---------------------------------------------------------------------------
// V001: classes and built-in types

defineRule({
  id: 'V001',
  family: 'V',
  title: 'Godot 3 class or built-in type name',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: 'A class or type Godot 4 renamed: Spatial, KinematicBody2D, Reference, PoolStringArray, Quat, Transform.',
  why: 'Godot 4 has no class with this name, so the script fails to parse. The replacement is the same thing under its new name; its methods changed too, so scan again after renaming.',
  check(ctx, rule) {
    const { tables } = loadRenames();
    const entryFor = (name) => {
      const slot = tables.class.get(name) ?? tables.builtin_type.get(name);
      const e = slot?.high;
      if (!e) return null;
      if (adviceFor(null, name)) return null; // JSONParseResult is not a renamed JSON: V013 says what to write
      if (ctx.facts.hasClass(name)) return null;
      if (!replacementExists('class', e.to, ctx.resolver)) return null;
      if (declaredInProject(ctx, name)) return null;
      return e;
    };
    const emit = (s, e, entry, where) => ctx.report(rule, {
      s, e,
      message: `${tick(entry.from)} is the Godot 3 name; Godot 4 calls it ${tick(entry.to)}${where ? ` (${where})` : ''}.`,
      fix: { tier: 'auto', note: `Rename ${entry.from} to ${entry.to}.`, edits: [{ s, e, text: entry.to }] },
      facts: { from: entry.from, to: entry.to, source: SOURCE },
    });

    for (const t of ctx.nodes('TypeRef')) {
      const first = t.path?.[0];
      const entry = first && entryFor(first);
      if (entry) emit(t.s, t.s + first.length, entry, 'type hint');
    }
    const extendsTargets = [];
    for (const n of ctx.nodes('ExtendsDecl')) extendsTargets.push(n.target);
    for (const n of ctx.nodes('ClassDecl')) if (n.extends) extendsTargets.push(n.extends);
    for (const n of ctx.nodes('ClassNameDecl')) if (n.extends) extendsTargets.push(n.extends);
    for (const target of extendsTargets) {
      if (target.kind !== 'class') continue;
      const first = target.value.split('.')[0];
      const entry = entryFor(first);
      if (entry) emit(target.tok.s, target.tok.s + first.length, entry, 'extends');
    }
    for (const n of ctx.nodes('Name')) {
      if (n._ref?.kind !== 'unknown' || n.keyword) continue;
      const entry = entryFor(n.name);
      if (entry) emit(n.s, n.e, entry, null);
    }
  },
});

// ---------------------------------------------------------------------------
// V003: functions

/**
 * The classes the converter's note names as the owner of an old name: "RigidBody2D", "NavigationServer2D, NavigationServer3D",
 * "Label -- Breaks AcceptDialog.". Other notes ("Multiplayer API", "Math functions") name no class and say nothing here.
 */
function ownersIn(facts, note) {
  if (!note) return [];
  return note.split(/,|;|--/).map((part) => part.trim().split(/\s+/)[0]).filter((name) => name && facts.hasClass(name));
}

function functionCandidates(name) {
  const { tables } = loadRenames();
  const slot = tables.function.get(name);
  const out = [];
  if (slot?.high) out.push({ ...slot.high, conf: 'high' });
  for (const c of slot?.context ?? []) out.push({ ...c, conf: 'context', note: undefined }); // the engine's note is a comment for its own developers
  for (const x of EXTRA.function) if (x.from === name) out.push({ ...x, conf: 'context', note: x.note });
  return out;
}

defineRule({
  id: 'V003',
  family: 'V',
  title: 'Godot 3 function name',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: 'A function or method Godot 4 renamed: rand_range, stepify, deg2rad, instance, change_scene, set_shader_param, OS.get_ticks_msec.',
  why: 'The old name does not exist in Godot 4, so the call fails when the script runs (or is reported as an unknown function when it loads).',
  check(ctx, rule) {
    const { facts } = ctx;
    const seen = new Set();

    const consider = (calleeNode, nameTok, name) => {
      let info = receiverInfo(ctx, calleeNode);
      if (info.kind === 'unknown' && calleeNode.type === 'Attr') {
        // The scenes know what `Scene.instantiate()`, `$Node`, or a variable set once from one of those is. It is a
        // guess about the class (the node may carry a script), so it stays weak.
        const found = receiverOf(ctx, calleeNode.obj, (c) => facts.hasClass(c));
        if (found) info = { kind: 'inst', cls: found.type, complete: true, weak: true };
      }
      if (calleeNode.type === 'Name' && calleeNode._ref?.kind !== 'unknown') return;
      if (existsOnClass(ctx, info, name)) return;
      const guessed = !!info.cls && info.complete !== false; // the class is a guess when the receiver is weak: `$Node`, `var x = Foo.new()`
      const known = guessed && !info.weak;
      const cands = functionCandidates(name);
      for (const cand of cands) {
        if (cand.conf === 'high') {
          if (!known) {
            if (ctx.project.declared.has(name) || facts.memberExists(name)) continue;
            // The old name belonged to one class (set_speed was InputEventMouseMotion's). A receiver of a class that no
            // owner could be, or extend, is not the thing that was renamed.
            const owners = ownersIn(facts, cand.note);
            if (owners.length && info.cls && facts.hasClass(info.cls) && !owners.some((o) => facts.isSubclassOf(o, info.cls) || facts.isSubclassOf(info.cls, o))) continue;
          }
          const toOk = known ? (!!facts.resolve(info.cls, cand.to) || !!facts.resolveGlobal(cand.to)) : (facts.memberExists(cand.to) || !!facts.resolveGlobal(cand.to));
          if (!toOk) continue;
          const confidence = known ? 'high' : 'medium';
          const key = `${nameTok.s}`;
          if (seen.has(key)) return;
          seen.add(key);
          ctx.report(rule, {
            s: nameTok.s, e: nameTok.e, confidence,
            message: `${tick(name)} is the Godot 3 name; Godot 4 calls it ${tick(cand.to)}.`,
            fix: { tier: known ? 'auto' : 'review', note: `Rename ${name} to ${cand.to}.`, edits: [{ s: nameTok.s, e: nameTok.e, text: cand.to }] },
            facts: { from: name, to: cand.to, receiver: info.cls ?? null, source: SOURCE },
          });
          return;
        }
        // context rows: only when the receiver is known to be one of the named classes
        const receivers = cand.receivers ?? [];
        if (!guessed || !receivers.length) continue;
        if (!receivers.some((r) => facts.isSubclassOf(info.cls, r))) continue;
        if (!(facts.resolve(info.cls, cand.to))) continue;
        const key = `${nameTok.s}`;
        if (seen.has(key)) return;
        seen.add(key);
        ctx.report(rule, {
          s: nameTok.s, e: nameTok.e, confidence: 'context',
          message: `${tick(name)} on ${tick(info.cls)} is the Godot 3 name; Godot 4 calls it ${tick(cand.to)}.`,
          fix: { tier: info.weak || info.open ? 'review' : 'auto', note: cand.note ?? `Rename ${name} to ${cand.to}.`, edits: [{ s: nameTok.s, e: nameTok.e, text: cand.to }] },
          facts: { from: name, to: cand.to, receiver: info.cls, source: SOURCE },
        });
        return;
      }
    };

    for (const call of ctx.nodes('Call')) {
      const c = calleeOf(call);
      if (!c.name) continue;
      consider(c.node, c.nameTok, c.name);
    }

    // OS.get_ticks_msec() and friends moved to Time.
    for (const call of ctx.nodes('Call')) {
      const callee = call.callee;
      if (callee.type !== 'Attr' || callee.obj.type !== 'Name') continue;
      const row = EXTRA.moved.find((m) => m.cls === callee.obj.name && m.from === callee.name);
      if (!row) continue;
      if (facts.resolve(row.cls, row.from)) continue;
      if (!facts.resolve(row.toCls, row.to)) continue;
      if (callee.obj._ref?.kind !== 'singleton' && callee.obj._ref?.kind !== 'class') continue;
      if (seen.has(`${callee.nameTok.s}`)) continue;
      seen.add(`${callee.nameTok.s}`);
      ctx.report(rule, {
        s: callee.obj.s, e: callee.nameTok.e,
        message: `${tick(`${row.cls}.${row.from}()`)} moved to ${tick(`${row.toCls}.${row.to}()`)} in Godot 4.`,
        fix: { tier: 'auto', note: `Use ${row.toCls}.${row.to}().`, edits: [{ s: callee.obj.s, e: callee.nameTok.e, text: `${row.toCls}.${row.to}` }] },
        facts: { from: `${row.cls}.${row.from}`, to: `${row.toCls}.${row.to}`, source: 'Godot 4 Time singleton' },
      });
    }

    // funcref(object, "method") is Callable(object, "method").
    for (const call of ctx.nodes('Call')) {
      const callee = call.callee;
      if (callee.type !== 'Name' || callee.name !== 'funcref' || callee._ref?.kind !== 'unknown' || call.args.length !== 2) continue;
      if (declaredInProject(ctx, 'funcref') || seen.has(`${callee.s}`)) continue;
      seen.add(`${callee.s}`);
      ctx.report(rule, {
        s: callee.s, e: callee.e, confidence: 'high',
        message: '`funcref(object, "method")` is Godot 3; Godot 4 writes `Callable(object, "method")`.',
        fix: { tier: 'auto', note: 'Use Callable(object, "method").', edits: [{ s: callee.s, e: callee.e, text: 'Callable' }] },
        facts: { from: 'funcref', to: 'Callable', source: SOURCE },
      });
    }

    // Global functions that are gone with no direct replacement.
    for (const call of ctx.nodes('Call')) {
      if (call.callee.type !== 'Name' || call.callee._ref?.kind !== 'unknown') continue;
      const row = EXTRA.gone.find((g) => g.from === call.callee.name);
      if (!row || declaredInProject(ctx, row.from)) continue;
      ctx.report(rule, {
        s: call.callee.s, e: call.callee.e, confidence: 'high',
        message: `${tick(`${row.from}()`)} is gone in Godot 4.`,
        fix: { tier: 'review', note: row.advice },
        facts: { from: row.from, source: SOURCE },
      });
    }
  },
});

// ---------------------------------------------------------------------------
// V004: properties

/**
 * Renamed properties whose value also changed meaning. Renaming alone would compile and then
 * do something else, so these are never auto fixes. `literals` rewrites the assigned value
 * when it is a plain literal.
 */
const VALUE_CHANGED = {
  pause_mode: {
    note: 'Godot 3 pause_mode 0, 1, 2 became process_mode inherit, pausable, always (the numbers are 0, 1, 3). Use the Node.PROCESS_MODE_* constants.',
    literals: { 0: 'Node.PROCESS_MODE_INHERIT', 1: 'Node.PROCESS_MODE_PAUSABLE', 2: 'Node.PROCESS_MODE_ALWAYS' },
    modern: /^(?:Node\.)?PROCESS_MODE_[A-Z_]+$/,
  },
  autowrap: {
    note: 'autowrap_mode takes a mode (TextServer.AUTOWRAP_WORD, AUTOWRAP_OFF, ...), not true or false.',
    literals: { true: 'TextServer.AUTOWRAP_WORD', false: 'TextServer.AUTOWRAP_OFF' },
    modern: /^TextServer\.AUTOWRAP_[A-Z_]+$/,
  },
  wrap_enabled: {
    note: 'wrap_mode takes a mode (TextEdit.LINE_WRAPPING_BOUNDARY or LINE_WRAPPING_NONE), not true or false.',
    literals: { true: 'TextEdit.LINE_WRAPPING_BOUNDARY', false: 'TextEdit.LINE_WRAPPING_NONE' },
    modern: /^TextEdit\.LINE_WRAPPING_[A-Z_]+$/,
  },
  syntax_highlighting: { note: 'syntax_highlighter takes a SyntaxHighlighter resource (for example CodeHighlighter.new()), not true.' },
  icon_align: { note: 'icon_alignment takes a HorizontalAlignment (HORIZONTAL_ALIGNMENT_LEFT, CENTER, RIGHT), not a Godot 3 ALIGN_* value.' },
  tab_align: { note: 'tab_alignment takes a TabBar.AlignmentMode, not a Godot 3 ALIGN_* value.' },
  enabled_focus_mode: { note: 'enabled_focus_mode is gone; focus_mode now covers it.' },
};

defineRule({
  id: 'V004',
  family: 'V',
  title: 'Godot 3 property name',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: 'A property Godot 4 renamed: rect_size, rect_position, translation, pause_mode, margin_left, autowrap.',
  why: 'The old property does not exist in Godot 4. Reading it fails, and assigning to it either fails or silently sets nothing.',
  check(ctx, rule) {
    const { tables } = loadRenames();
    const { facts } = ctx;
    const emit = (nameS, nameE, entry, info, confidence, tier, node) => {
      const changed = VALUE_CHANGED[entry.from];
      const edits = [{ s: nameS, e: nameE, text: entry.to }];
      let note = `Rename ${entry.from} to ${entry.to}.`;
      let alreadyModern = false;
      if (changed) {
        const parent = node._p;
        const value = parent?.type === 'Assign' && parent.op === '=' && parent.target === node ? parent.value : null;
        alreadyModern = !!value && !!changed.modern && changed.modern.test(ctx.text(value));
        if (!alreadyModern) {
          tier = 'review';
          note = changed.note;
          const literal = value?.type === 'Literal' && (value.kind === 'bool' || value.kind === 'int') ? changed.literals?.[value.raw] : null;
          if (literal) edits.push({ s: value.s, e: value.e, text: literal });
          else if (changed.literals) edits.length = 0;
        }
      }
      ctx.report(rule, {
        s: nameS, e: nameE, confidence,
        message: `${tick(entry.from)} is the Godot 3 property; Godot 4 calls it ${tick(entry.to)}${info.cls && !info.weak ? ` on ${tick(info.cls)}` : ''}.${changed && !alreadyModern ? ' Its value changed too.' : ''}`,
        fix: { tier, note, edits: edits.length ? edits : undefined },
        facts: { from: entry.from, to: entry.to, receiver: info.cls ?? null, source: SOURCE },
      });
    };

    const handle = (node, name, s, e) => {
      const slot = tables.property.get(name);
      if (!slot) return;
      const info = receiverInfo(ctx, node);
      if (info.cls && /^Dictionary\b/.test(info.cls)) return; // `data.translation` reads a key
      if (existsOnClass(ctx, info, name)) return;
      const guessed = !!info.cls && info.complete !== false; // a guess when the receiver is weak: `$Node`, `var x = Foo.new()`
      const known = guessed && !info.weak;
      if (slot.high) {
        if (!replacementExists('property', slot.high.to, ctx.resolver)) return;
        if (!known) {
          if (node.type === 'Name' || ctx.project.declared.has(name) || facts.memberExists(name)) return;
          return emit(s, e, slot.high, info, 'medium', 'review', node);
        }
        if (!facts.resolve(info.cls, slot.high.to)) return;
        return emit(s, e, slot.high, info, 'high', 'auto', node);
      }
      if (guessed) {
        for (const c of slot.context) {
          if ((c.receivers ?? []).some((r) => facts.isSubclassOf(info.cls, r)) && facts.resolve(info.cls, c.to)) return emit(s, e, c, info, 'context', 'review', node);
        }
      }
    };

    for (const n of ctx.nodes('Attr')) {
      if (n._p?.type === 'Call' && n._p.callee === n) continue;
      handle(n, n.name, n.nameTok.s, n.nameTok.e);
    }
    for (const n of ctx.nodes('Name')) {
      if (n._ref?.kind !== 'unknown' || n.keyword) continue;
      if (n._p?.type === 'Call' && n._p.callee === n) continue;
      handle(n, n.name, n.s, n.e);
    }
  },
});

// ---------------------------------------------------------------------------
// V006: constants, enum values and colors

defineRule({
  id: 'V006',
  family: 'V',
  title: 'Godot 3 constant, enum or color name',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: 'A constant Godot 4 renamed: BUTTON_LEFT, KEY_CONTROL, PAUSE_MODE_STOP, TYPE_INT_ARRAY, MARGIN_LEFT, Color.red.',
  why: 'The old constant does not exist in Godot 4, so the script fails to parse or reads an undefined name.',
  check(ctx, rule) {
    const { tables } = loadRenames();
    const { facts } = ctx;
    const extraEnum = new Map(EXTRA.enum.map((r) => [r.from, { ...r, conf: 'high' }]));
    const lookup = (name) => tables.enum.get(name)?.high ?? extraEnum.get(name) ?? null;

    for (const n of ctx.nodes('Name')) {
      if (n._ref?.kind !== 'unknown' || n.keyword) continue;
      const entry = lookup(n.name);
      if (!entry || facts.resolveGlobal(n.name)) continue;
      if (!replacementExists('enum', entry.to, ctx.resolver)) continue;
      if (declaredInProject(ctx, n.name)) continue;
      ctx.report(rule, {
        s: n.s, e: n.e,
        message: `${tick(entry.from)} is the Godot 3 name; Godot 4 calls it ${tick(entry.to)}.`,
        fix: { tier: 'auto', note: `Rename ${entry.from} to ${entry.to}.`, edits: [{ s: n.s, e: n.e, text: entry.to }] },
        facts: { from: entry.from, to: entry.to, source: SOURCE },
      });
    }

    for (const n of ctx.nodes('Attr')) {
      const recv = n._recv;
      if (n.obj.type !== 'Name' || recv?.k !== 'class') continue;
      if (n._p?.type === 'Call' && n._p.callee === n) continue;
      const cls = recv.name;
      if (facts.resolve(cls, n.name)) continue;
      if (cls === 'Color') {
        const entry = tables.color.get(n.name)?.high;
        if (!entry || !facts.resolve('Color', entry.to)) continue;
        ctx.report(rule, {
          s: n.nameTok.s, e: n.nameTok.e,
          message: `${tick(`Color.${entry.from}`)} is the Godot 3 spelling; Godot 4 constants are upper case: ${tick(`Color.${entry.to}`)}.`,
          fix: { tier: 'auto', note: `Use Color.${entry.to}.`, edits: [{ s: n.nameTok.s, e: n.nameTok.e, text: entry.to }] },
          facts: { from: entry.from, to: entry.to, source: SOURCE },
        });
        continue;
      }
      const entry = lookup(n.name);
      if (!entry || !facts.resolve(cls, entry.to)) continue;
      ctx.report(rule, {
        s: n.nameTok.s, e: n.nameTok.e,
        message: `${tick(`${cls}.${entry.from}`)} is the Godot 3 name; Godot 4 calls it ${tick(`${cls}.${entry.to}`)}.`,
        fix: { tier: 'auto', note: `Rename ${entry.from} to ${entry.to}.`, edits: [{ s: n.nameTok.s, e: n.nameTok.e, text: entry.to }] },
        facts: { from: entry.from, to: entry.to, source: SOURCE },
      });
    }
  },
});
