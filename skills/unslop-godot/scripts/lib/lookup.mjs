// Does this name exist in Godot, and since when? The answer comes from the facts (the
// engine's own class reference for every version) and from the engine's Godot 3 rename
// tables, never from memory.
//
// A query is one of: `Class`, `Class.member`, `@annotation`, a global function or constant
// (`clamp`, `PI`), a Godot 3 name (`KinematicBody2D`, `instance`), or a bare member name
// (`move_and_slide`), which is looked for on every class.

import { beyondFacts } from './rules/beyond.mjs';
import { adviceFor } from './rules/godot3-advice.mjs';
import { godot3Classes, loadRenames } from './rules/renames-data.mjs';
import { EXTRA } from './rules/renames-extra.mjs';
import { nearest } from './util/distance.mjs';

// Words that were GDScript 1 keywords. The engine's rename table has no row for them.
const GODOT3_KEYWORDS = {
  yield: 'a Godot 3 keyword. Godot 4 uses `await`: `await get_tree().create_timer(1.0).timeout`, `await some_signal`.',
  tool: 'a Godot 3 keyword. Godot 4 writes `@tool` on the first line of the script.',
  export: 'a Godot 3 keyword. Godot 4 writes `@export var x: int = 5`.',
  onready: 'a Godot 3 keyword. Godot 4 writes `@onready var x = $Node`.',
  setget: 'a Godot 3 keyword. Godot 4 writes the setter and getter under the variable: `var hp: int:` then `set(value):` and `get:`.',
  remote: 'a Godot 3 networking keyword. Godot 4 uses the `@rpc` annotation on the function.',
  master: 'a Godot 3 networking keyword. Godot 4 uses the `@rpc` annotation on the function.',
  puppet: 'a Godot 3 networking keyword. Godot 4 uses the `@rpc` annotation on the function.',
  remotesync: 'a Godot 3 networking keyword. Godot 4 uses `@rpc("any_peer", "call_local")`.',
  sync: 'a Godot 3 networking keyword. Godot 4 uses `@rpc("any_peer", "call_local")`.',
};

// Godot 3 methods with no one-to-one name in Godot 4.
const REMOVED_METHODS = {
  move_and_slide_with_snap: 'is a Godot 3 method. Godot 4 has no such method: the snap became the `floor_snap_length` property, and `move_and_slide()` takes no arguments.',
  interpolate_property: 'is a Godot 3 Tween method. In Godot 4 a Tween is made with `create_tween()` and animated with `tween_property(object, "property", final_value, duration)`.',
  interpolate_method: 'is a Godot 3 Tween method. In Godot 4 use `create_tween().tween_method(callable, from, to, duration)`.',
  interpolate_callback: 'is a Godot 3 Tween method. In Godot 4 use `create_tween().tween_callback(callable)`.',
  set_input_as_handled: 'moved: `get_tree().set_input_as_handled()` is Godot 3. Godot 4 calls it on the viewport: `get_viewport().set_input_as_handled()`.',
};

const RENAME_KINDS = ['class', 'builtin_type', 'function', 'property', 'enum', 'color', 'signal'];

/** `func name(a: T = d) -> R`, `var name: T`, `signal name(a: T)` and so on, as GDScript spells them. */
export function signature(hit) {
  if (!hit) return null;
  const params = (list) => (list ?? []).map((p) => `${p.name}${p.type ? `: ${p.type}` : ''}${p.default !== undefined && p.default !== '' ? ` = ${p.default}` : ''}`).join(', ');
  switch (hit.kind) {
    case 'method': {
      const flags = String(hit.flags ?? '').split(/\s+/).filter(Boolean);
      return `func ${hit.name}(${params(hit.params)}) -> ${hit.returns ?? 'void'}${flags.length ? `  # ${flags.join(', ')}` : ''}`;
    }
    case 'property': return `var ${hit.name}: ${hit.type ?? 'Variant'}`;
    case 'signal': return `signal ${hit.name}(${params(hit.params)})`;
    case 'constant': return `const ${hit.name}${hit.value !== undefined && hit.value !== '' ? ` = ${hit.value}` : ''}${hit.enumName ? `  # ${hit.enumName}` : ''}`;
    case 'annotation': return hit.params?.length ? `${hit.name}(${params(hit.params)})` : hit.name;
    default: return null;
  }
}

/** The Godot 3 names that a row of the engine's tables replaces, as `{ kind, from, to, confidence, note }`. */
function godot3Rows(name) {
  const { tables } = loadRenames();
  const out = [];
  for (const kind of RENAME_KINDS) {
    const slot = tables[kind]?.get(name);
    if (!slot) continue;
    for (const row of [slot.high, ...slot.context]) {
      if (row) out.push({ kind, from: row.from, to: row.to, confidence: row.conf, note: row.note });
    }
  }
  return out;
}

/**
 * A name that is in no Godot 4 version but was in Godot 3.6, as a lookup answer; null when the
 * Godot 3 reference does not know it either. `cls` is a Godot 4 class (or null for a class name).
 */
function removedAnswer(facts, base, { cls, name }) {
  const g3 = facts.godot3;
  if (!g3) return null;
  let hit = null;
  if (cls === null) {
    if (!g3.hasClass(name)) return null;
    hit = { owner: null, kind: 'class' };
  } else {
    for (const c of godot3Classes(g3, cls, facts)) {
      hit = g3.member(c, name);
      if (hit) break;
    }
    if (!hit) return null;
  }
  const symbol = cls === null ? name : `${cls}.${name}`;
  const advice = adviceFor(hit.owner, name);
  const what = hit.kind === 'class' ? 'a Godot 3 class' : `a Godot 3 ${hit.kind}${hit.owner && hit.owner !== cls ? ` of ${hit.owner}` : ''}`;
  const sentence = `${symbol} is ${what}. Godot 4 does not have it.${advice ? ` ${advice}` : ' Look for what does that job in the Godot 4 class reference.'}`;
  return { ...base, kind: 'godot3', found: true, symbol, existsInTarget: false, removedFrom: { owner: hit.owner, kind: hit.kind, tag: g3.tag }, sentence };
}

function classNames(facts) {
  return Object.keys(facts.classes).filter((c) => facts.classes[c] && facts.hasClass(c));
}

function historyView(facts, symbol) {
  const h = facts.history(symbol);
  const out = {
    symbol,
    existsInTarget: h.presentAtTarget,
    addedIn: h.addedIn ?? null,
    removedIn: h.removedIn ?? null,
    deprecatedIn: h.deprecatedIn ?? null,
    note: h.note ?? null,
    replacements: h.replacements ?? [],
    owner: h.owner ?? null,
  };
  return { raw: h, view: out };
}

/**
 * @returns {{ query: string, kind: string, found: boolean, ... }} a plain object, the same
 * for every query shape: `kind`, `symbol`, `existsInTarget`, `addedIn`, `removedIn`, `deprecatedIn`,
 * `signature`, `replacements`, `godot3`, `didYouMean`, `classes`, `sentence`.
 * `answeredFor` is the version the facts spoke for. It is `target` unless the target is newer than
 * the facts, and then a name the facts lack gets a sentence that says the target may have added it.
 */
export function lookup(query, { facts }) {
  const answer = lookupFacts(String(query).trim(), facts);
  const beyond = beyondFacts(facts);
  if (answer.found || answer.kind === 'empty' || !beyond) return answer;
  return { ...answer, sentence: `${answer.sentence}${beyond.note}` };
}

function lookupFacts(q, facts) {
  const base = { query: q, target: facts.target.label, answeredFor: facts.answeredFor, found: false, godot3: [], didYouMean: [] };

  if (!q) return { ...base, kind: 'empty', sentence: 'Give a name to look up: a class (Node2D), a member (Node2D.position), an annotation (@export) or a function (clamp).' };

  // `@export`, `@GDScript.@export`
  if (q.startsWith('@')) {
    const name = q.includes('.') ? q.slice(q.lastIndexOf('.') + 1) : q;
    const key = `@GDScript.${name.startsWith('@') ? name : `@${name}`}`;
    const { raw, view } = historyView(facts, key);
    if (raw.known) {
      const hit = facts.annotation(name);
      return { ...base, ...view, kind: 'annotation', found: true, symbol: name, signature: signature(hit ? { ...hit, kind: 'annotation', name } : null), sentence: facts.describe(key).replace(`@GDScript.${name.startsWith('@') ? name : `@${name}`}`, name.startsWith('@') ? name : `@${name}`) };
    }
    const close = facts.suggestAnnotation(name);
    return { ...base, kind: 'annotation', didYouMean: close, sentence: `${name} is not a GDScript annotation in any Godot 4 version.${close.length ? ` Did you mean ${close.join(' or ')}?` : ''}` };
  }

  const dot = q.indexOf('.');
  if (dot > 0) return memberLookup(q, q.slice(0, dot), q.slice(dot + 1), { facts, base });

  // A class, known in some version.
  if (facts.classes[q] && Object.keys(facts.classes[q]).length) return classLookup(q, { facts, base });

  // A global function, constant or enum (`clamp`, `PI`, `Side`).
  const global = ['@GDScript', '@GlobalScope'].map((owner) => ({ owner, h: facts.history(`${owner}.${q}`) })).find((x) => x.h.known);
  if (global) {
    const hit = facts.resolveGlobal(q);
    const { view } = historyView(facts, `${global.owner}.${q}`);
    return { ...base, ...view, kind: 'global', found: true, symbol: q, signature: signature(hit), sentence: facts.describe(`${global.owner}.${q}`).replace(`${global.owner}.${q}`, q) };
  }

  // A Godot 3 name.
  const rows = godot3Rows(q);
  if (rows.length) return godot3Answer(q, rows, { facts, base });

  if (Object.hasOwn(GODOT3_KEYWORDS, q)) {
    return { ...base, kind: 'godot3', found: true, symbol: q, existsInTarget: false, sentence: `${q} is ${GODOT3_KEYWORDS[q]}` };
  }
  const gone = EXTRA.gone.find((g) => g.from === q);
  if (gone) return { ...base, kind: 'godot3', found: true, symbol: q, existsInTarget: false, sentence: `\`${gone.from}()\` is gone in Godot 4. ${gone.advice}` };
  if (Object.hasOwn(REMOVED_METHODS, q)) {
    return { ...base, kind: 'godot3', found: true, symbol: q, existsInTarget: false, sentence: `${q} ${REMOVED_METHODS[q]}` };
  }
  const extraRows = ['function', 'enum'].flatMap((k) => EXTRA[k].filter((r) => r.from === q).map((r) => ({ kind: k, from: r.from, to: r.to, confidence: 'high', note: r.note })));
  if (extraRows.length && !godot3Rows(q).length) return godot3Answer(q, extraRows, { facts, base });

  // A member of some class.
  const owners = facts.classesWithMember(q);
  if (owners.length) {
    // The classes people mean come first: the ones nearest the root of the hierarchy.
    const sorted = owners.sort((a, b) => facts.ancestors(a).length - facts.ancestors(b).length || a.localeCompare(b));
    const first = facts.resolve(sorted[0], q);
    return {
      ...base, kind: 'member-name', found: true, symbol: q, classes: sorted, existsInTarget: true, signature: signature(first),
      sentence: `${q} is a member of ${sorted.length > 8 ? `${sorted.slice(0, 8).join(', ')} and ${sorted.length - 8} more classes` : sorted.join(', ')} in Godot ${facts.answeredFor}. Name the class to get its history: ${sorted[0]}.${q}`,
    };
  }
  if (facts.memberKnown(q)) {
    return { ...base, kind: 'member-name', found: true, existsInTarget: false, symbol: q, sentence: `${q} is a member in some Godot 4 versions, but no class has it in ${facts.answeredFor}. Name the class to see when it was added or removed.` };
  }

  const old = removedAnswer(facts, base, { cls: null, name: q });
  if (old) return old;
  const g3Owners = facts.godot3?.classesWithMember(q) ?? [];
  if (g3Owners.length) {
    const pick = g3Owners.find((o) => adviceFor(o.owner, q)) ?? g3Owners[0];
    const advice = adviceFor(pick.owner, q);
    return { ...base, kind: 'godot3', found: true, symbol: q, existsInTarget: false, removedFrom: { owner: pick.owner, kind: pick.kind, tag: facts.godot3.tag }, sentence: `${q} is a Godot 3 ${pick.kind} of ${pick.owner}${g3Owners.length > 1 ? ` (and ${g3Owners.length - 1} other class${g3Owners.length > 2 ? 'es' : ''})` : ''}. Godot 4 does not have it.${advice ? ` ${advice}` : ' Look for what does that job in the Godot 4 class reference.'}` };
  }

  const close = nearest(q, [...classNames(facts), ...facts.memberNameList()], { limit: 3 });
  return { ...base, kind: 'unknown', didYouMean: close, sentence: `${q} is not a class, member, annotation or function in Godot ${facts.versions[0].minor} to ${facts.versions[facts.versions.length - 1].minor}.${close.length ? ` Did you mean ${close.join(' or ')}?` : ''}` };
}

function classLookup(name, { facts, base }) {
  const { view } = historyView(facts, name);
  const info = facts.classInfo(name);
  const renamed = facts.compatClass(name);
  const sentence = [facts.describe(name)];
  if (info?.inherits) sentence.push(`inherits ${[info.inherits, ...facts.ancestors(info.inherits)].join(' > ')}`);
  return { ...base, ...view, kind: 'class', found: true, symbol: name, inherits: info ? [info.inherits, ...facts.ancestors(info.inherits)].filter(Boolean) : [], compatName: renamed, sentence: sentence.join('; ') };
}

function memberLookup(q, cls, member, { facts, base }) {
  if (!facts.classes[cls] || !Object.keys(facts.classes[cls]).length) {
    const rows = godot3Rows(cls);
    if (rows.length) {
      const answer = godot3Answer(cls, rows, { facts, base, member });
      const to = rows.find((r) => r.confidence === 'high' && (r.kind === 'class' || r.kind === 'builtin_type') && facts.hasClass(r.to))?.to;
      if (!to) return answer;
      const inner = memberLookup(`${to}.${member}`, to, member, { facts, base });
      return { ...answer, sentence: `${answer.sentence} ${inner.sentence}` };
    }
    const old = removedAnswer(facts, base, { cls: null, name: cls });
    if (old) return { ...old, symbol: q };
    const close = nearest(cls, classNames(facts), { limit: 3 });
    return { ...base, kind: 'unknown', didYouMean: close.map((c) => `${c}.${member}`), sentence: `${cls} is not a Godot class in ${facts.versions[0].minor} to ${facts.versions[facts.versions.length - 1].minor}.${close.length ? ` Did you mean ${close.map((c) => `${c}.${member}`).join(' or ')}?` : ''}` };
  }
  const { raw, view } = historyView(facts, q);
  if (!raw.known) {
    const close = facts.suggest(cls, member, 3);
    const rows = godot3Rows(member);
    const where = facts.classesWithMember(member).filter((c) => c !== cls).sort();
    const moved = EXTRA.moved.find((m) => m.cls === cls && m.from === member);
    if (moved) {
      return { ...base, kind: 'godot3', found: true, symbol: q, existsInTarget: false, replacements: [`${moved.toCls}.${moved.to}`], godot3: [{ kind: 'function', from: q, to: `${moved.toCls}.${moved.to}`, confidence: 'high' }], sentence: `${q} moved in Godot 4: use ${moved.toCls}.${moved.to}.` };
    }
    if (Object.hasOwn(REMOVED_METHODS, member)) {
      return { ...base, kind: 'godot3', found: true, symbol: q, existsInTarget: false, sentence: `${q} ${REMOVED_METHODS[member]}` };
    }
    if (!rows.length) {
      const old = removedAnswer(facts, base, { cls, name: member });
      if (old) return old;
    }
    const parts = [`${q} is not in any Godot ${facts.versions[0].minor} to ${facts.versions[facts.versions.length - 1].minor} class reference.`];
    if (close.length) parts.push(`Did you mean ${close.map((c) => `${cls}.${c}`).join(' or ')}?`);
    if (rows.length) parts.push(`${member} is a Godot 3 name: ${rows.map((r) => `${r.to}`).join(' or ')} in Godot 4.`);
    else if (where.length) parts.push(`${member} exists on ${where.slice(0, 5).join(', ')}${where.length > 5 ? ' and others' : ''}.`);
    return { ...base, kind: 'member', symbol: q, didYouMean: close.map((c) => `${cls}.${c}`), godot3: rows, classes: where, sentence: parts.join(' ') };
  }
  const hit = facts.resolve(cls, member, { idx: raw.presentAtTarget ? facts.index : raw.lastIndex });
  const sig = signature(hit);
  const parts = [facts.describe(q)];
  if (raw.owner && raw.owner !== cls) parts.push(`declared on ${raw.owner}`);
  if (raw.gaps?.length) parts.push(`missing in ${raw.gaps.join(', ')}`);
  return { ...base, ...view, kind: 'member', found: true, symbol: q, memberKind: hit?.kind ?? raw.kind, signature: sig, sentence: parts.join('; ') };
}

function godot3Answer(name, rows, { facts, base, member }) {
  const real = rows.filter((r) => r.confidence === 'high');
  const chosen = real.length ? real : rows;
  const target = chosen.map((r) => r.to);
  const exists = chosen.filter((r) => {
    if (r.kind === 'class' || r.kind === 'builtin_type') return facts.hasClass(r.to);
    return facts.memberExists(r.to) || !!facts.resolveGlobal(r.to);
  });
  const sentence = `${name} is a Godot 3 name (${chosen.map((r) => r.kind.replace('_', ' ')).join('/')}). Godot 4 calls it ${target.join(' or ')}${exists.length === chosen.length ? '' : `; ${chosen.length - exists.length} of those do not exist in ${facts.answeredFor}`}.`;
  return { ...base, kind: 'godot3', found: true, symbol: member ? `${name}.${member}` : name, godot3: rows, replacements: target, existsInTarget: false, sentence };
}
