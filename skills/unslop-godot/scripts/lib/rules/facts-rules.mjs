// V010, V011, V012 and A001: every symbol a script uses is checked against the
// API facts for the project's Godot version.
//
//   not in the target, but in a newer version        -> V010 (too new)
//   in older versions, gone by the target            -> V011 (removed)
//   in the target, with a deprecation note           -> V012 (deprecated)
//   in no version of that class at all               -> A001 (unknown member)
//
// A reference is judged only when its receiver is certain. An unresolved
// receiver yields no finding, and a member that some subclass or some
// project script declares is not called unknown.

import { plainNote } from '../facts.mjs';
import { defineRule } from './registry.mjs';
import { hintFor } from './hints.mjs';
import { isKnownRename } from './renames-data.mjs';
import { classDocsUrl } from './util.mjs';

const tick = (s) => `\`${s}\``;

/** Types whose members are looked up at runtime: whatever a script, a plugin or a JavaScript page defines. */
const DYNAMIC_CLASSES = new Set(['Object', 'Variant', 'GDScript', 'JavaScriptObject', 'JNISingleton']);

function declaredInProject(ctx, name) {
  const { project, resolver, model } = ctx;
  return project.classNames.has(name) || project.autoloads.has(name) || project.declared.has(name) || !!resolver.findClassModel(name, model);
}

/** `Key`, `Error`, `ProcessMode`: enum names usable as types, global or inherited from the script's engine base. */
function isEnumName(ctx, name) {
  if (ctx.facts.resolveGlobal(name)?.kind === 'enum') return true;
  const base = ctx.resolver.chain(ctx.model).native;
  return !!base && !!ctx.facts.enumOwner(base, name);
}

function projectHasForeignClasses(ctx) {
  const p = ctx.project;
  if (p._foreign === undefined) p._foreign = p.allFiles.some((f) => f.endsWith('.gdextension') || f.endsWith('.cs'));
  return p._foreign;
}

function describeSince(facts, h) {
  return facts.versionLabel(h.firstIndex);
}

/** too new / removed for a symbol that is not present at the target. */
function judgeHistory(facts, h) {
  if (!h.known) return null;
  if (h.presentAtTarget) return null;
  if (h.firstIndex > facts.index) return { status: 'tooNew', h };
  return { status: 'removed', h };
}

function collectRefs(ctx) {
  if (ctx._symbolRefs) return ctx._symbolRefs;
  const refs = [];
  ctx._symbolRefs = refs;
  const { facts, resolver } = ctx;
  const foreign = projectHasForeignClasses(ctx);

  // ---- classes -----------------------------------------------------------
  const classRef = (name, s, e, where) => {
    if (facts.hasClass(name)) {
      const info = facts.classInfo(name);
      if (info.deprecated !== undefined) refs.push({ status: 'deprecated', kind: 'class', cls: name, symbol: name, note: info.deprecated, s, e, where });
      return;
    }
    if (declaredInProject(ctx, name)) return;
    if (isEnumName(ctx, name)) return;
    const h = facts.history(name);
    const judged = judgeHistory(facts, h);
    if (judged) { refs.push({ ...judged, kind: 'class', cls: name, symbol: name, s, e, where }); return; }
    if (isKnownRename(name) || foreign) return;
    if (where === 'type' || where === 'extends') refs.push({ status: 'missing', kind: 'class', cls: name, symbol: name, s, e, where });
  };

  for (const t of ctx.nodes('TypeRef')) {
    const first = t.path?.[0];
    if (!first || first === 'void' || first === 'Variant') continue;
    // `Node.ProcessMode`-style enum types and inner classes of project scripts
    if (t.path.length > 1 && (facts.hasClass(first) || declaredInProject(ctx, first))) continue;
    classRef(first, t.s, t.s + first.length, 'type');
  }
  const extendsTargets = [];
  for (const n of ctx.nodes('ExtendsDecl')) extendsTargets.push(n.target);
  for (const n of ctx.nodes('ClassDecl')) if (n.extends) extendsTargets.push(n.extends);
  for (const n of ctx.nodes('ClassNameDecl')) if (n.extends) extendsTargets.push(n.extends);
  for (const target of extendsTargets) {
    if (target.kind !== 'class') continue;
    const first = target.value.split('.')[0];
    classRef(first, target.tok.s, target.tok.s + first.length, 'extends');
  }

  // ---- members -------------------------------------------------------------
  for (const n of ctx.nodes('Attr')) {
    const hit = n._hit;
    const recv = n._recv;
    if (!hit || !recv) continue;
    const tok = n.nameTok;
    if (hit.source === 'native' && hit.kind) {
      if (hit.deprecated !== undefined) refs.push({ status: 'deprecated', kind: 'member', cls: hit.owner, member: n.name, symbol: `${hit.owner}.${n.name}`, note: hit.deprecated, s: tok.s, e: tok.e });
      continue;
    }
    if (hit.kind) continue; // found on a script
    // `Object` is the type of anything a plugin or singleton hands back; its members are not knowable.
    if (recv.k === 'inst' && !recv.model && DYNAMIC_CLASSES.has(recv.name)) continue;
    // `dict.key` reads a key; only a call on it is a method that has to exist.
    if (recv.k === 'inst' && /^Dictionary\b/.test(recv.name) && !(n._p?.type === 'Call' && n._p.callee === n)) continue;
    let cls = null;
    let scriptModel = null;
    const flags = { final: false, open: false, weak: !!recv.weak, fromPath: !!recv.fromPath, scriptClass: false, via: 'inst' };
    if (recv.k === 'class') { cls = recv.name; flags.final = true; flags.via = 'static'; }
    else if (recv.k === 'inst' && !recv.model) {
      cls = hit.cls ?? (recv.name.startsWith('Array[') ? 'Array' : recv.name);
      flags.final = resolver.isValueType(cls) || resolver.singletons().has(recv.name) || !recv.open;
      flags.open = !!recv.open;
    } else if (recv.model || recv.k === 'script') {
      if (!hit.complete || !hit.native) continue;
      cls = hit.native;
      flags.scriptClass = true;
      flags.open = true;
      scriptModel = recv.model;
    }
    if (!cls || !facts.hasClass(cls)) continue;
    const h = facts.history(`${cls}.${n.name}`);
    const judged = judgeHistory(facts, h);
    if (judged) {
      if (flags.open && resolver.subclassesWithMember(cls, n.name).length) continue;
      refs.push({ ...judged, kind: 'member', cls, member: n.name, symbol: `${cls}.${n.name}`, s: tok.s, e: tok.e, flags });
      continue;
    }
    if (h.known) continue; // present at the target through some path we did not resolve
    // Nothing named this on that class, in any version.
    if (isKnownRename(n.name)) continue;
    let scriptName = null;
    if (flags.scriptClass) {
      // The receiver is one script class: a member that class lacks is a bug unless a subclass adds it.
      if (resolver.hasDynamicMembers(scriptModel)) continue;
      if (resolver.subclassScriptDeclares(scriptModel, n.name)) continue;
      if (resolver.subclassesWithMember(cls, n.name).length) continue;
      if (ctx.literals.has(n.name)) continue;
      if (foreign && /^[A-Z]/.test(n.name)) continue;
      scriptName = scriptModel.name ?? scriptModel.className ?? null;
    } else if (flags.open) {
      if (resolver.subclassesWithMember(cls, n.name).length) continue; // a downcast, not a typo
      if (declaredInProject(ctx, n.name)) continue; // a script in this project may add it
      if (ctx.literals.has(n.name)) continue; // guarded by has_method("x"), call("x"), "x" in obj
      if (/^[A-Z][A-Za-z0-9]*[a-z]/.test(n.name)) continue; // PascalCase: C# or GDExtension, see A005
      if ((flags.weak || flags.fromPath) && facts.memberExists(n.name)) continue;
    }
    refs.push({ status: 'missing', kind: 'member', cls, scriptName, model: scriptModel, member: n.name, symbol: `${scriptName ?? cls}.${n.name}`, s: tok.s, e: tok.e, flags, called: n._p?.type === 'Call' && n._p.callee === n, argc: n._p?.type === 'Call' && n._p.callee === n ? n._p.args.length : undefined });
  }

  // ---- bare names ---------------------------------------------------------------
  const chainNative = resolver.chain(ctx.model);
  for (const n of ctx.nodes('Name')) {
    const ref = n._ref;
    if (!ref || n.keyword) continue;
    const name = n.name;
    if (name === '_') continue; // the match wildcard and the conventional unused name
    if (ref.kind === 'global' && ref.hit.deprecated !== undefined) {
      refs.push({ status: 'deprecated', kind: 'global', cls: ref.hit.owner, member: name, symbol: name, note: ref.hit.deprecated, s: n.s, e: n.e });
    } else if (ref.kind === 'member' && ref.hit.source === 'native' && ref.hit.deprecated !== undefined) {
      refs.push({ status: 'deprecated', kind: 'member', cls: ref.hit.owner, member: name, symbol: `${ref.hit.owner}.${name}`, note: ref.hit.deprecated, s: n.s, e: n.e });
    } else if (ref.kind === 'class' && ref.cls) {
      const info = facts.classInfo(ref.cls);
      if (info?.deprecated !== undefined) refs.push({ status: 'deprecated', kind: 'class', cls: ref.cls, symbol: ref.cls, note: info.deprecated, s: n.s, e: n.e });
    } else if (ref.kind === 'class-other-version') {
      const h = facts.history(name);
      const judged = judgeHistory(facts, h);
      if (judged) refs.push({ ...judged, kind: 'class', cls: name, symbol: name, s: n.s, e: n.e });
    } else if (ref.kind === 'unknown' && !ref.incomplete && chainNative.complete) {
      const native = chainNative.native;
      let judged = null;
      let symbol = name;
      const tries = [];
      if (native) tries.push(`${native}.${name}`);
      tries.push(`@GlobalScope.${name}`, `@GDScript.${name}`);
      for (const sym of tries) {
        const h = facts.history(sym);
        if (!h.known) continue;
        const j = judgeHistory(facts, h);
        if (j) { judged = j; symbol = sym.startsWith('@') ? name : sym; break; }
        break;
      }
      if (judged) { refs.push({ ...judged, kind: 'name', cls: native, member: name, symbol, s: n.s, e: n.e }); continue; }
      if (isKnownRename(name)) continue;
      if (declaredInProject(ctx, name)) continue;
      if (foreign && /^[A-Z]/.test(name)) continue;
      if (facts.classes[name] && !facts.hasClass(name)) continue; // judged above as a class
      refs.push({ status: 'missing', kind: 'name', cls: native, member: name, symbol: name, s: n.s, e: n.e, called: n._p?.type === 'Call' && n._p.callee === n });
    }
  }

  return refs;
}

function fixNote(ctx, ref) {
  const { facts } = ctx;
  const parts = [];
  if (ref.cls && ref.member) {
    const hint = hintFor(facts, ref.cls, ref.member);
    if (hint?.use.length) parts.push(`Use ${hint.use.map(tick).join(' or ')}.`);
    else if (hint?.note) parts.push(hint.note);
    else {
      const near = facts.suggest(ref.cls, ref.member, 3, ref.called);
      const accessor = ['set_', 'get_', 'is_'].map((p) => facts.resolve(ref.cls, `${p}${ref.member}`, { kinds: ['method'] })).find((m) => m?.deprecated);
      if (near.length) parts.push(`Did you mean ${near.map(tick).join(', ')}?`);
      else if (accessor) parts.push(plainNote(accessor.deprecated));
    }
  }
  return parts.join(' ');
}

function newerOrOlder(ctx, ref) {
  const { facts } = ctx;
  const h = ref.h;
  const target = facts.target.label;
  if (ref.status === 'tooNew') {
    return { since: describeSince(facts, h), target };
  }
  const last = facts.versions[h.lastIndex].minor;
  return { removedIn: h.removedIn, last, target };
}

// ---------------------------------------------------------------------------

defineRule({
  id: 'V010',
  family: 'V',
  title: 'API newer than the project\'s Godot version',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'The script uses a class, method, property, constant or signal that was added after the project\'s Godot version.',
  why: 'The project says it runs on an older Godot than the one that added this. It parses in a newer editor and fails in the project\'s own.',
  check(ctx, rule) {
    for (const ref of collectRefs(ctx)) {
      if (ref.status !== 'tooNew') continue;
      const { since, target } = newerOrOlder(ctx, ref);
      const weak = ref.flags?.weak || ref.flags?.fromPath;
      ctx.report(rule, {
        s: ref.s, e: ref.e,
        confidence: weak ? 'medium' : 'high',
        message: `${tick(ref.symbol)} was added in Godot ${since}; this project targets ${target}.`,
        fix: { tier: 'review', note: `Use an equivalent that exists in ${target}, or raise the project's Godot version.` },
        facts: { symbol: ref.symbol, addedIn: since, target },
        docs: ref.cls ? [classDocsUrl(since, ref.cls.replace(/^@/, ''))] : undefined,
      });
    }
  },
});

defineRule({
  id: 'V011',
  family: 'V',
  title: 'API removed before the project\'s Godot version',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'The script uses a class, method, property, constant or signal that exists in older Godot versions but is gone in the project\'s.',
  why: 'Code written against an older API fails once the project runs a version that removed it.',
  check(ctx, rule) {
    for (const ref of collectRefs(ctx)) {
      if (ref.status !== 'removed') continue;
      const { removedIn, last, target } = newerOrOlder(ctx, ref);
      const weak = ref.flags?.weak || ref.flags?.fromPath;
      const note = fixNote(ctx, ref);
      const replacements = ref.h.replacements?.map((r) => r.name).slice(0, 3) ?? [];
      ctx.report(rule, {
        s: ref.s, e: ref.e,
        confidence: weak ? 'medium' : 'high',
        message: `${tick(ref.symbol)} was removed in Godot ${removedIn} (last in ${last}); this project targets ${target}.${replacements.length ? ` Its deprecation note pointed to ${replacements.map(tick).join(', ')}.` : ''}`,
        fix: { tier: 'review', note: note || 'Use the replacement from the upgrade guide for that version.' },
        facts: { symbol: ref.symbol, removedIn, lastVersion: last, target, replacements },
      });
    }
  },
});

defineRule({
  id: 'V012',
  family: 'V',
  title: 'Deprecated API',
  severity: 'advisory',
  confidence: 'high',
  tier: 'manual',
  summary: 'The script uses an API the class reference marks deprecated at the project\'s Godot version. It still works.',
  why: 'Deprecated APIs keep working for now and are removed later. Move to the replacement when you next touch the code; never as a blind search and replace.',
  check(ctx, rule) {
    const seen = new Set();
    for (const ref of collectRefs(ctx)) {
      if (ref.status !== 'deprecated') continue;
      if (seen.has(ref.symbol)) continue; // once per file
      seen.add(ref.symbol);
      const note = plainNote(ref.note);
      ctx.report(rule, {
        s: ref.s, e: ref.e,
        message: `${tick(ref.symbol)} is deprecated in Godot ${ctx.facts.target.label}${note ? `: ${note}` : '.'}`,
        fix: { tier: 'manual', note: note || 'See the class reference for the replacement.' },
        facts: { symbol: ref.symbol, note },
      });
    }
  },
});

defineRule({
  id: 'A001',
  family: 'A',
  title: 'Unknown member or identifier',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'The script calls a method, reads a property or names a class that Godot has in no version: usually an invented API.',
  why: 'Models invent plausible names. Godot reports them only when the line runs, as a crash or a silent null.',
  check(ctx, rule) {
    const { facts } = ctx;
    const uses = new Map();
    for (const ref of collectRefs(ctx)) if (ref.status === 'missing' && (ref.kind === 'class' || ref.kind === 'name')) uses.set(ref.symbol, (uses.get(ref.symbol) ?? 0) + 1);
    const reported = new Set();
    for (const ref of collectRefs(ctx)) {
      if (ref.status !== 'missing') continue;
      if (ref.kind === 'class' || ref.kind === 'name') {
        if (reported.has(ref.symbol)) continue; // once per file; the count goes in the message
        reported.add(ref.symbol);
      }
      const more = ref.kind === 'class' || ref.kind === 'name' ? (uses.get(ref.symbol) > 1 ? ` It is used ${uses.get(ref.symbol)} times in this file.` : '') : '';
      if (ref.kind === 'class') {
        ctx.report(rule, {
          s: ref.s, e: ref.e, confidence: 'medium',
          message: `${tick(ref.symbol)} is not a class in Godot ${facts.target.label} or in this project's scripts.${more}`,
          fix: { tier: 'review', note: 'Check the spelling against the class reference, or create the class with class_name.' },
          facts: { symbol: ref.symbol },
        });
        continue;
      }
      if (ref.kind === 'name') {
        const near = ref.cls ? facts.suggest(ref.cls, ref.member, 3, ref.called) : [];
        const own = [...ctx.model.funcs.keys(), ...ctx.model.vars.keys(), ...ctx.model.consts.keys()].filter((n) => n !== ref.member);
        const close = own.filter((n) => levenshtein(n.toLowerCase(), ref.member.toLowerCase()) <= Math.max(1, Math.floor(ref.member.length / 4)));
        const sugg = [...close, ...near].slice(0, 3);
        ctx.report(rule, {
          s: ref.s, e: ref.e, confidence: 'medium',
          message: `${tick(ref.member)} is not declared in this script, in what it extends, or in the Godot ${facts.target.label} API.${sugg.length ? ` Did you mean ${sugg.map(tick).join(', ')}?` : ''}${more}`,
          fix: { tier: 'review', note: sugg.length ? `Did you mean ${sugg.map(tick).join(', ')}?` : 'Declare it, or use the real API name.' },
          facts: { symbol: ref.member, base: ref.cls ?? null },
        });
        continue;
      }
      const hint = hintFor(facts, ref.cls, ref.member);
      const flags = ref.flags ?? {};
      let near = hint?.use.length ? hint.use : facts.suggest(ref.cls, ref.member, 3, ref.called);
      let message;
      if (ref.scriptName) {
        const own = [...new Set(ctx.resolver.chain(ref.model).models.flatMap((m) => [...m.funcs.keys(), ...m.vars.keys(), ...m.consts.keys(), ...m.signals.keys()]))];
        const close = own.filter((n) => levenshtein(n.toLowerCase(), ref.member.toLowerCase()) <= Math.max(1, Math.floor(ref.member.length / 4)));
        near = [...close, ...near].slice(0, 3);
        message = `${tick(ref.member)} is not a member of ${tick(ref.scriptName)}, of what it extends (${ref.cls}), or of any script that extends it.`;
      } else {
        const last = facts.versionLabel(facts.versions.length - 1);
        message = `${tick(`${ref.cls}.${ref.member}`)} is not in the Godot API (checked 4.0 to ${last}).`;
      }
      const sure = flags.final && !flags.weak && !flags.fromPath;
      const fitting = near.filter((name) => acceptsArgs(facts, ref.cls, name, ref.argc));
      const edits = fitting.length && (near.length === 1 || hint?.use.length) ? [{ s: ref.s, e: ref.e, text: fitting[0] }] : undefined;
      const mismatch = near.length && !fitting.length ? ` Its arguments differ: check ${tick(near[0])} in the class reference.` : '';
      const noteText = hint?.note ?? (near.length ? `Use ${near.map(tick).join(' or ')}.${mismatch}` : ref.scriptName ? `Declare it in ${ref.scriptName}, or use a member it has.` : 'Check the class reference for the real name.');
      ctx.report(rule, {
        s: ref.s, e: ref.e,
        confidence: sure || ref.scriptName ? 'high' : 'medium',
        message,
        fix: { tier: 'review', note: noteText, edits },
        facts: { symbol: ref.symbol, suggestions: near },
        docs: ref.scriptName ? undefined : [classDocsUrl(facts.target.label, ref.cls)],
      });
    }
  },
});

/** Can `cls.name` be called with `argc` arguments? True when the call count is unknown or the name is not a method. */
function acceptsArgs(facts, cls, name, argc) {
  if (argc === undefined) return true;
  const m = facts.resolve(cls, name, { kinds: ['method'] });
  if (!m) return true;
  if (String(m.flags).includes('vararg')) return true;
  const required = m.params.filter((p) => p.default === undefined || p.default === null || p.default === '').length;
  return argc >= required && argc <= m.params.length;
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}
