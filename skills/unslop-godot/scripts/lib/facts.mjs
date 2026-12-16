// The facts API: what Godot's API looked like in each version, generated from
// the engine's class reference (tools/build-facts.mjs). Nothing here is
// remembered by hand.
//
// A symbol is stored as runs over the ordered version list, so every question
// is answered for the project's own version: does it exist, what is it called
// through the base classes, what did it replace, since when is it deprecated.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { Godot3 } from './godot3.mjs';
import { editDistance } from './util/distance.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_FACTS_DIR = join(HERE, '..', '..', 'facts');

const BUCKETS = { method: 'm', property: 'p', signal: 's', constant: 'c', annotation: 'a' };
const KIND_ORDER = ['method', 'property', 'signal', 'constant', 'annotation'];

export function parseVersion(text) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text).trim());
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: m[3] === undefined ? 0 : +m[3], text: `${m[1]}.${m[2]}${m[3] === undefined ? '' : `.${m[3]}`}` };
}

export function compareVersions(a, b) {
  const pa = typeof a === 'string' ? parseVersion(a) : a;
  const pb = typeof b === 'string' ? parseVersion(b) : b;
  return pa.major - pb.major || pa.minor - pb.minor || pa.patch - pb.patch;
}

function runAt(runs, idx) {
  if (!runs) return undefined;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (idx >= r[0] && idx <= r[1]) return r[2];
  }
  return undefined;
}

function decodeParams(rows) {
  return (rows ?? []).map((p) => ({ name: p[0], type: p[1], default: p[2] }));
}

const DECODE = {
  method: (v) => ({ returns: v[0], params: decodeParams(v[1]), flags: v[2] ?? '', deprecated: v[3] || undefined, experimental: v[4] || undefined }),
  property: (v) => ({ type: v[0], setter: v[1] ?? '', getter: v[2] ?? '', enumName: v[3] ?? '', deprecated: v[4] || undefined, experimental: v[5] || undefined }),
  signal: (v) => ({ params: decodeParams(v[0]), deprecated: v[1] || undefined, experimental: v[2] || undefined }),
  constant: (v) => ({ value: v[0], enumName: v[1] ?? '', deprecated: v[2] || undefined, experimental: v[3] || undefined }),
  annotation: (v) => ({ params: decodeParams(v[0]), flags: v[1] ?? '', deprecated: v[2] || undefined }),
};

/** Replacement symbols named in a deprecation note, e.g. "Use [method foo] instead." */
export function replacementsFromNote(note) {
  if (!note) return [];
  const out = [];
  for (const m of note.matchAll(/\[(?:(method|member|signal|constant|enum|constructor|annotation|theme_item)\s+)?([A-Za-z_@][A-Za-z0-9_@.]*)\]/g)) {
    if (m[1] === 'param') continue;
    out.push({ kind: m[1] ?? 'class', name: m[2] });
  }
  return out;
}

/**
 * A deprecation note as plain words. The class reference writes BBCode ("Use [method foo]
 * instead."); a person reading a terminal wants "Use foo() instead." The first sentence is
 * enough: the long ones explain editor clicks that the rest of the report already covers.
 */
export function plainNote(note, { max = 160 } = {}) {
  if (!note) return '';
  let text = note
    .replace(/\[(?:method|constructor)\s+([^\]\s]+)\]/g, '$1()')
    .replace(/\[(?:member|signal|constant|enum|annotation|theme_item|param|operator)\s+([^\]\s]+)\]/g, '$1')
    .replace(/\[url(?:=[^\]]*)?\]([^[]*)\[\/url\]/g, '$1')
    .replace(/\[br\]/g, ' ')
    .replace(/\[\/?(?:code|codeblock|codeblocks|b|i|u|s|kbd|center|gdscript|csharp|lang=\w+)\]/g, '')
    .replace(/\[([A-Za-z_@][A-Za-z0-9_@.]*)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const end = text.search(/[.!?](\s|$)/);
  if (end !== -1) text = text.slice(0, end + 1);
  if (text.length > max) text = `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
  return text;
}

/** A map keyed by names a script chose: `constructor` and `toString` are names like any other, and must not find an entry. */
const bare = (obj) => Object.assign(Object.create(null), obj);

/** The parsed files are JSON objects; every table in them that a name is looked up in loses its prototype. */
function withoutPrototypes(data) {
  data.classes = bare(data.classes);
  for (const rec of Object.values(data.classes)) {
    for (const bucket of Object.values(BUCKETS)) if (rec[bucket]) rec[bucket] = bare(rec[bucket]);
  }
  if (data.runtime) {
    data.runtime.hidden = bare(data.runtime.hidden);
    data.runtime.compat = bare(data.runtime.compat);
  }
  if (data.compat?.classes) data.compat.classes = bare(data.compat.classes);
  if (data.compat?.setters) {
    data.compat.setters = bare(data.compat.setters);
    for (const cls of Object.keys(data.compat.setters)) data.compat.setters[cls] = bare(data.compat.setters[cls]);
  }
  return data;
}

const SHARED = new WeakMap(); // parsed data -> caches that do not depend on the target version
const LOADED = new Map(); // facts file -> parsed data

function sharedFor(data) {
  let s = SHARED.get(data);
  if (!s) SHARED.set(data, (s = { accessors: new Map(), chains: new Map(), members: null, enums: new Map(), godot3: undefined }));
  return s;
}

export class Facts {
  /**
   * @param data the parsed symbols file
   * @param target a version such as "4.2" or "4.2.2"; the newest facts when omitted
   */
  constructor(data, target) {
    this.data = data;
    this.versions = data.versions;
    this.classes = data.classes;
    this._shared = sharedFor(data);
    this._accessors = this._shared.accessors;
    this._chains = this._shared.chains;
    const last = this.versions.length - 1;
    if (!target) {
      this.target = { label: this.versions[last].id, index: last, minor: this.versions[last].minor, known: true };
    } else {
      const parsed = parseVersion(target);
      if (!parsed) throw new Error(`"${target}" is not a Godot version. Write the number, for example 4.3 or 4.2.2.`);
      const minor = `${parsed.major}.${parsed.minor}`;
      // 4.7 asks for the latest patch. 4.7.0 pins the original 4.7-stable tag.
      const exact = parsed.text === minor ? null : this.versions.findIndex((v) => v.id === (parsed.patch === 0 ? minor : parsed.text));
      let index = exact !== null && exact >= 0 ? exact : -1;
      if (index < 0) {
        for (let i = last; i >= 0; i--) if (this.versions[i].minor === minor) { index = i; break; }
      }
      if (index < 0) {
        // Newer (or older) than the facts. Use the nearest and say so.
        const newer = compareVersions(parsed.text, this.versions[last].id) > 0;
        index = newer ? last : 0;
        this.target = { label: parsed.text, index, minor, known: false, nearest: this.versions[index].id, beyond: newer };
      } else {
        this.target = { label: parsed.text, index, minor, known: true };
      }
    }
  }

  /** `overlay: false` loads the class reference alone, without the engine-measured members. */
  static load({ dir = DEFAULT_FACTS_DIR, target, overlay = true } = {}) {
    const file = join(dir, 'symbols.json.gz');
    let data = LOADED.get(file);
    if (!data) {
      if (!existsSync(file)) throw new Error(`facts not found at ${file}; run: node tools/build-facts.mjs`);
      data = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
      const runtime = join(dir, 'runtime.json');
      data.runtime = existsSync(runtime) ? JSON.parse(readFileSync(runtime, 'utf8')) : null;
      const compat = join(dir, 'compat_classes.json');
      data.compat = existsSync(compat) ? JSON.parse(readFileSync(compat, 'utf8')) : null;
      const godot3 = join(dir, 'godot3.json.gz');
      data.godot3File = existsSync(godot3) ? godot3 : null; // read when something asks for it
      withoutPrototypes(data);
      LOADED.set(file, data);
    }
    if (!overlay && data.runtime) return new Facts({ ...data, runtime: null }, target);
    return new Facts(data, target);
  }

  get index() { return this.target.index; }

  /** The version the facts can speak for: the target itself, or the nearest version they cover when the target is outside them. */
  get answeredFor() { return this.target.known ? this.target.label : this.target.nearest; }

  /** The Godot 3.6 class reference (names only), or null when the facts folder has no godot3.json.gz. */
  get godot3() {
    const shared = this._shared;
    if (shared.godot3 === undefined) {
      const file = this.data.godot3File;
      shared.godot3 = file ? new Godot3(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'))) : null;
    }
    return shared.godot3;
  }

  versionLabel(idx) {
    const v = this.versions[idx];
    const first = this.versions.findIndex((x) => x.minor === v.minor);
    return first === idx ? v.minor : v.id;
  }

  // ---- classes -----------------------------------------------------------

  _state(name, idx = this.index) {
    const rec = this.classes[name];
    if (!rec) return null;
    const s = runAt(rec.r, idx);
    return s === undefined ? null : s;
  }

  hasClass(name, idx = this.index) {
    return this._state(name, idx) !== null;
  }

  /**
   * What the engine creates when a scene or resource names a class that Godot 4 renamed: the new
   * class, or null when the engine has no alias for the old name at the target version (the node
   * then loads as a plain placeholder). Measured on 4.2.2 and 4.7.2: docs/phase0.md.
   */
  compatClass(name) {
    const compat = this.data.compat;
    const entry = compat?.classes[name];
    if (!entry) return null;
    const minor = compat.versions.includes(this.target.minor) ? this.target.minor : compat.versions[compat.versions.length - 1];
    for (const [to, versions] of Object.entries(entry)) if (versions.includes(minor)) return to;
    return null;
  }

  classInfo(name, idx = this.index) {
    const s = this._state(name, idx);
    if (!s) return null;
    return { name, inherits: s[0] || null, deprecated: s[1] || undefined, origin: s[2] ?? 'core' };
  }

  /** Base classes of `name` at a version, nearest first. */
  ancestors(name, idx = this.index) {
    const key = `${idx}:${name}`;
    let chain = this._chains.get(key);
    if (chain) return chain;
    chain = [];
    const seen = new Set([name]);
    let cur = this._state(name, idx);
    while (cur && cur[0] && !seen.has(cur[0])) {
      chain.push(cur[0]);
      seen.add(cur[0]);
      cur = this._state(cur[0], idx);
    }
    this._chains.set(key, chain);
    return chain;
  }

  isSubclassOf(name, base, idx = this.index) {
    return name === base || this.ancestors(name, idx).includes(base);
  }

  // ---- members -----------------------------------------------------------

  _own(owner, kind, member, idx) {
    const rec = this.classes[owner];
    if (!rec) return undefined;
    const bucket = rec[BUCKETS[kind]];
    if (!bucket) return undefined;
    const v = runAt(bucket[member], idx);
    return v === undefined ? undefined : DECODE[kind](v);
  }

  /** accessor name -> property, for every class at a version (built once). */
  _accessorTable(idx) {
    let table = this._accessors.get(idx);
    if (table) return table;
    table = new Map();
    for (const [cls, rec] of Object.entries(this.classes)) {
      if (!rec.p || runAt(rec.r, idx) === undefined) continue;
      let perClass;
      for (const [prop, runs] of Object.entries(rec.p)) {
        const v = runAt(runs, idx);
        if (!v) continue;
        for (const acc of [v[1], v[2]]) {
          if (!acc) continue;
          perClass ??= new Map();
          if (!perClass.has(acc)) perClass.set(acc, { property: prop, role: acc === v[1] ? 'setter' : 'getter', type: v[0], deprecated: v[4] || undefined });
        }
      }
      if (perClass) table.set(cls, perClass);
    }
    this._accessors.set(idx, table);
    return table;
  }

  /**
   * Resolve `member` on `className` through its base classes at a version.
   * Returns { owner, kind, via?, ...entry } or null. Property setters and
   * getters count as callable methods (`set_position`), because the XML lists
   * them only as attributes of the property.
   */
  resolve(className, member, { idx = this.index, kinds = KIND_ORDER } = {}) {
    const chain = [className, ...this.ancestors(className, idx)];
    for (const owner of chain) {
      if (!this.hasClass(owner, idx)) continue;
      for (const kind of kinds) {
        const entry = this._own(owner, kind, member, idx);
        if (entry) return { owner, kind, name: member, ...entry };
      }
      if (kinds.includes('method')) {
        const acc = this._accessorTable(idx).get(owner)?.get(member);
        if (acc) {
          return { owner, kind: 'method', name: member, via: 'property', property: acc.property, role: acc.role, returns: acc.role === 'getter' ? acc.type : 'void', params: acc.role === 'setter' ? [{ name: 'value', type: acc.type }] : [], flags: '', deprecated: acc.deprecated };
        }
      }
      const live = this._runtimeMember(owner, member, kinds) ?? this._setterMember(owner, member, kinds, idx);
      if (live) return { owner, name: member, ...live };
      if (kinds.includes('property')) {
        // The class reference leaves out some stored properties (NavigationPolygon.vertices);
        // a getter and a setter next to the name say the property exists.
        const implicit = this._implicitProperty(owner, member, idx);
        if (implicit) return { owner, kind: 'property', name: member, ...implicit };
      }
    }
    return null;
  }

  /**
   * Members the real engine has that the class reference does not list (facts/runtime.json,
   * measured on one engine build): stored properties, and names kept for old projects.
   */
  _runtimeMember(owner, member, kinds) {
    const rt = this.data.runtime;
    if (!rt) return null;
    const hidden = rt.hidden[owner];
    if (hidden) {
      if (hidden.p?.includes(member) && kinds.includes('property')) return { kind: 'property', type: 'Variant', hidden: true };
      if (hidden.m?.includes(member) && kinds.includes('method')) return { kind: 'method', returns: 'Variant', params: [], flags: '', hidden: true };
      if (hidden.s?.includes(member) && kinds.includes('signal')) return { kind: 'signal', params: [], hidden: true };
    }
    if (rt.compat[owner]?.includes(member)) {
      const kind = kinds.includes('property') ? 'property' : kinds[0];
      return { kind, type: 'Variant', returns: 'Variant', params: [], flags: '', compat: true, deprecated: 'The engine still accepts this for old projects, but the class reference no longer lists it.' };
    }
    return null;
  }

  /**
   * A property the class still takes by name, for projects made before it was renamed
   * (`material.flags_unshaded = true`). The class reference does not list it; the engine's source
   * says which versions take it, and whether a script can read it as well as set it
   * (facts/compat_classes.json, `setters`).
   */
  _setterMember(owner, member, kinds, idx) {
    if (!kinds.includes('property')) return null;
    const entry = this.data.compat?.setters?.[owner]?.[member];
    if (!entry) return null;
    const minor = this.versions[idx].minor;
    const writable = !!entry.set?.includes(minor);
    const readable = !!entry.get?.includes(minor);
    if (!writable && !readable) return null;
    const when = readable ? '' : ' when you set it (reading it fails)';
    const note = entry.to
      ? `Renamed to [member ${entry.to}]; the engine still takes the old name for old projects${when}.`
      : `The engine still takes it for old projects${when}, but the class reference no longer lists it.`;
    return { kind: 'property', type: 'Variant', compat: true, writable, readable, to: entry.to, deprecated: note };
  }

  /** A property the reference does not list, but whose accessor methods it does. */
  _implicitProperty(owner, member, idx) {
    const getter = this._own(owner, 'method', `get_${member}`, idx) ?? this._own(owner, 'method', `is_${member}`, idx);
    const setter = this._own(owner, 'method', `set_${member}`, idx);
    if (!setter || !getter) return null;
    // `get_meta(name)` and `set_meta(name, value)` look up an entry by name: they are not the accessors of a property.
    if ((getter.params?.length ?? 0) !== 0 || setter.params?.length !== 1) return null;
    // Accessors the reference marks deprecated are what is left of a property that moved elsewhere.
    if (setter.deprecated || getter.deprecated) return null;
    return { type: getter.returns ?? 'Variant', implicit: true, via: 'accessors' };
  }

  /** member name -> [{ cls, bucket, runs }] across every class and version (built once). */
  _memberIndex() {
    if (this._shared.members) return this._shared.members;
    const index = new Map();
    for (const [cls, rec] of Object.entries(this.classes)) {
      for (const bucket of ['m', 'p', 's', 'c', 'a']) {
        if (!rec[bucket]) continue;
        for (const [name, runs] of Object.entries(rec[bucket])) {
          let list = index.get(name);
          if (!list) index.set(name, (list = []));
          list.push({ cls, bucket, runs });
        }
      }
    }
    this._shared.members = index;
    return index;
  }

  /** Classes that declare (or, for setters and getters, expose) a member of this name at a version. */
  classesWithMember(name, idx = this.index) {
    const out = new Set();
    for (const { cls, runs } of this._memberIndex().get(name) ?? []) {
      if (runAt(runs, idx) !== undefined && runAt(this.classes[cls].r, idx) !== undefined) out.add(cls);
    }
    for (const [cls, perClass] of this._accessorTable(idx)) if (perClass.has(name)) out.add(cls);
    for (const cls of this._runtimeClassesWith(name)) if (runAt(this.classes[cls]?.r, idx) !== undefined) out.add(cls);
    return [...out];
  }

  /** Classes the engine probe found `name` on (hidden or kept for old projects). */
  _runtimeClassesWith(name) {
    const rt = this.data.runtime;
    if (!rt) return [];
    const out = [];
    for (const [cls, h] of Object.entries(rt.hidden)) if (h.p?.includes(name) || h.m?.includes(name) || h.s?.includes(name)) out.push(cls);
    for (const [cls, names] of Object.entries(rt.compat)) if (names.includes(name)) out.push(cls);
    return out;
  }

  /** True when some class has a member of this name at the version. */
  memberExists(name, idx = this.index) {
    for (const { cls, runs } of this._memberIndex().get(name) ?? []) {
      if (runAt(runs, idx) !== undefined && runAt(this.classes[cls].r, idx) !== undefined) return true;
    }
    for (const perClass of this._accessorTable(idx).values()) if (perClass.has(name)) return true;
    return this._runtimeClassesWith(name).length > 0;
  }

  /** Every member name that some class has at the version: what a mistyped bare name can be matched against. */
  memberNameList(idx = this.index) {
    const out = [];
    for (const [name, owners] of this._memberIndex()) {
      if (owners.some(({ cls, runs }) => runAt(runs, idx) !== undefined && runAt(this.classes[cls].r, idx) !== undefined)) out.push(name);
    }
    return out;
  }

  /** True when the name is a member somewhere in any version we know. */
  memberKnown(name) {
    if (this._memberIndex().has(name)) return true;
    for (let idx = 0; idx < this.versions.length; idx++) {
      for (const perClass of this._accessorTable(idx).values()) if (perClass.has(name)) return true;
    }
    return false;
  }

  /** Names a script could call or read on `className`: for "did you mean". */
  /**
   * Every member name on a class and its bases at a version. `called` narrows it: true for
   * names that can be called (methods and property accessors), false for names that are read
   * (properties, signals, constants).
   */
  memberNames(className, idx = this.index, called = undefined) {
    const out = new Set();
    const keys = called === true ? ['m'] : called === false ? ['p', 's', 'c'] : ['m', 'p', 's', 'c'];
    for (const owner of [className, ...this.ancestors(className, idx)]) {
      const rec = this.classes[owner];
      if (!rec || runAt(rec.r, idx) === undefined) continue;
      for (const key of keys) {
        if (!rec[key]) continue;
        for (const [name, runs] of Object.entries(rec[key])) if (runAt(runs, idx) !== undefined) out.add(name);
      }
      if (called !== false) {
        const acc = this._accessorTable(idx).get(owner);
        if (acc) for (const name of acc.keys()) out.add(name);
      }
    }
    return out;
  }

  /**
   * Names close to a misspelt member: a few letters apart, never a shared prefix (`set_color`
   * is not `set`). `called` says whether the name was called or read; see memberNames.
   */
  suggest(className, member, limit = 3, called = undefined) {
    const want = member.toLowerCase();
    const allowed = Math.floor(want.length / 4);
    if (allowed < 1) return [];
    const scored = [];
    for (const name of this.memberNames(className, this.index, called)) {
      if (name === member) continue;
      const d = editDistance(want, name.toLowerCase());
      if (d <= allowed) scored.push([d, name]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
    return scored.slice(0, limit).map((x) => x[1]);
  }

  /** Annotation names close to a misspelt one: `@exports` for `@export`. Names keep their `@`. */
  suggestAnnotation(name, limit = 3) {
    const bare = name.replace(/^@/, '').toLowerCase();
    const allowed = Math.max(1, Math.floor(bare.length / 4));
    const rec = this.classes['@GDScript'];
    const scored = [];
    for (const [known, runs] of Object.entries(rec?.a ?? {})) {
      if (runAt(runs, this.index) === undefined) continue;
      const d = editDistance(bare, known.replace(/^@/, '').toLowerCase());
      if (d <= allowed) scored.push([d, `@${known.replace(/^@/, '')}`]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
    return scored.slice(0, limit).map((x) => x[1]);
  }

  // ---- globals (utility functions, constants, annotations) --------------

  /** A bare identifier at script scope: utility function, global enum, GDScript built-in. */
  resolveGlobal(name, { idx = this.index } = {}) {
    for (const owner of ['@GDScript', '@GlobalScope']) {
      if (!this.hasClass(owner, idx)) continue;
      for (const kind of ['method', 'constant', 'property']) {
        const entry = this._own(owner, kind, name, idx);
        if (entry) return { owner, kind, name, ...entry };
      }
      if (this._enumNames(owner, idx).has(name)) return { owner, kind: 'enum', name };
    }
    return null;
  }

  /** Enum names a class declares (from its constants) at a version. */
  _enumNames(cls, idx) {
    const key = `${cls}:${idx}`;
    let names = this._shared.enums.get(key);
    if (names) return names;
    names = new Set();
    const rec = this.classes[cls];
    if (rec?.c) {
      for (const runs of Object.values(rec.c)) {
        const v = runAt(runs, idx);
        if (v && v[1]) names.add(String(v[1]).split('.').pop());
      }
    }
    this._shared.enums.set(key, names);
    return names;
  }

  /** Is `name` an enum of `className` (or of a base class) at the version? Global enums use `@GlobalScope`. */
  hasEnum(className, name, idx = this.index) {
    for (const owner of [className, ...this.ancestors(className, idx)]) {
      if (this._enumNames(owner, idx).has(name)) return true;
    }
    return false;
  }

  /** The class that declares enum `name`, looking through the bases of `className`; null when none does. */
  enumOwner(className, name, idx = this.index) {
    for (const owner of [className, ...this.ancestors(className, idx)]) {
      if (this._enumNames(owner, idx).has(name)) return owner;
    }
    return null;
  }

  annotation(name, idx = this.index) {
    const entry = this._own('@GDScript', 'annotation', name.startsWith('@') ? name : `@${name}`, idx);
    return entry ?? null;
  }

  // ---- history -----------------------------------------------------------

  /**
   * How a symbol behaves across every version we have. `symbol` is `Class`,
   * `Class.member`, or `@GDScript.@annotation`. Members count as present when
   * they resolve through the inheritance chain of that version.
   */
  history(symbol) {
    const dot = symbol.indexOf('.', symbol.startsWith('@') ? 1 : 0);
    const cls = dot === -1 ? symbol : symbol.slice(0, dot);
    const member = dot === -1 ? null : symbol.slice(dot + 1);
    const rows = [];
    for (let idx = 0; idx < this.versions.length; idx++) {
      if (member === null) {
        const info = this.classInfo(cls, idx);
        rows.push(info ? { owner: cls, kind: 'class', deprecated: info.deprecated } : null);
      } else {
        const hit = this.resolve(cls, member, { idx });
        rows.push(hit ? { owner: hit.owner, kind: hit.kind, deprecated: hit.deprecated, via: hit.via, compat: hit.compat } : null);
      }
    }
    const present = rows.map((r) => r !== null);
    const first = present.indexOf(true);
    const last = present.lastIndexOf(true);
    const out = { symbol, known: first !== -1, presentAtTarget: rows[this.index] !== null };
    if (first === -1) return out;
    out.firstIndex = first;
    out.lastIndex = last;
    out.kind = rows[last].kind;
    // The class reference never lists it: the engine only takes the name, for old projects.
    if (rows.every((r) => !r || r.compat)) out.keptOnly = true;
    out.addedIn = this.versionLabel(first);
    if (last < this.versions.length - 1) {
      out.removedAfter = this.versions[last].minor;
      out.removedIn = this.versionLabel(last + 1);
    }
    const depIdx = rows.findIndex((r) => r && r.deprecated !== undefined);
    if (depIdx !== -1) {
      out.deprecatedIn = this.versionLabel(depIdx);
      const row = rows[last] ?? rows[depIdx];
      out.note = row.deprecated || rows[depIdx].deprecated;
      out.replacements = replacementsFromNote(out.note);
    }
    // Gaps: removed and brought back.
    const gaps = [];
    for (let i = first + 1; i < last; i++) if (!present[i]) gaps.push(this.versions[i].id);
    if (gaps.length) out.gaps = gaps;
    if (member !== null && rows[last].owner !== cls) out.owner = rows[last].owner;
    const owners = new Set(rows.filter(Boolean).map((r) => r.owner));
    if (owners.size > 1) out.movedBetween = [...owners];
    return out;
  }

  /** Human sentence for a lookup. */
  describe(symbol) {
    const h = this.history(symbol);
    if (!h.known) return `${symbol}: not in any Godot ${this.versions[0].minor} to ${this.versions[this.versions.length - 1].minor} class reference.`;
    const parts = [];
    if (h.keptOnly) {
      // An old name the engine takes, not a member of the class: "added in" would say it is new.
      const span = h.removedAfter ? `Godot ${h.addedIn} to ${h.removedAfter}` : `Godot ${h.addedIn} and later`;
      parts.push(`${symbol}: an old name that ${span} still take for old projects`);
      parts.push(h.presentAtTarget ? `Godot ${this.answeredFor} takes it` : `Godot ${this.answeredFor} does not`);
      const use = (h.replacements ?? []).map((r) => r.name);
      if (use.length) parts.push(`use ${use.join(' or ')}`);
      return parts.join('; ');
    }
    parts.push(h.presentAtTarget ? `${symbol}: exists in Godot ${this.answeredFor}` : `${symbol}: does not exist in Godot ${this.answeredFor}`);
    parts.push(`added in ${h.addedIn}`);
    if (h.removedIn) parts.push(`removed in ${h.removedIn}`);
    if (h.deprecatedIn) parts.push(`deprecated since ${h.deprecatedIn}${h.note ? `: ${plainNote(h.note)}` : ''}`);
    return parts.join('; ');
  }
}
