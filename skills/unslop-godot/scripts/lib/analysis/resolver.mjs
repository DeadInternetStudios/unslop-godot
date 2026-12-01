// Name and member resolution across the three layers a GDScript name can come
// from: the script (and the scripts it extends), the engine's classes for the
// project's Godot version, and the project's global names (class_name,
// autoloads). Every answer says whether it is certain; a name that cannot be
// resolved is reported as unknown, never as missing.

import { VALUE_TYPES } from './builtins.mjs';

const MAX_DEPTH = 32;

export class Resolver {
  constructor(project) {
    this.project = project;
    this.facts = project.facts;
    this._singletons = null;
    this._subclassMembers = new Map();
  }

  // ---- script base chain ----------------------------------------------------

  /** What `model` extends: { kind: 'native' | 'script' | 'unknown', ... } */
  baseOf(model) {
    const decl = model.extendsDecl;
    if (!decl) return { kind: 'native', name: 'RefCounted', implicit: true };
    if (decl.kind === 'path') {
      let res = decl.value;
      if (!res.startsWith('res://') && model.path) {
        const dir = model.path.slice(0, model.path.lastIndexOf('/') + 1);
        res = dir + res;
      }
      const file = this.project.scripts.get(res);
      return file ? { kind: 'script', model: file.model, file } : { kind: 'unknown', reason: `script ${decl.value} not found` };
    }
    const full = decl.value;
    const [first, ...rest] = full.split('.');
    if (rest.length === 0 && this.facts.hasClass(first)) return { kind: 'native', name: first };
    let target = this.findClassModel(first, model);
    for (const part of rest) {
      target = target?.inner.get(part) ?? null;
    }
    if (target) return { kind: 'script', model: target };
    if (rest.length && this.facts.hasClass(first)) return { kind: 'unknown', reason: `${full} is not a class` };
    // Known to Godot in some other version?
    if (rest.length === 0 && this.facts.classes[first]) return { kind: 'native', name: first, missingAtTarget: true };
    return { kind: 'unknown', reason: `class ${full} not found` };
  }

  /** An inner class visible from `from`, or a global class_name. */
  findClassModel(name, from) {
    for (let m = from; m; m = m.parent) {
      if (m.inner.has(name)) return m.inner.get(name);
      if (m.name === name && m.parent) return m;
    }
    return this.project.classNames.get(name)?.model ?? null;
  }

  /**
   * The base chain of a script, nearest first.
   * `native` is the engine class at the end of it, or null when the chain
   * breaks (unknown parent, cycle); then `complete` is false.
   */
  chain(model) {
    if (model._chain) return model._chain;
    const models = [model];
    let native = null;
    let complete = true;
    let cur = model;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const base = this.baseOf(cur);
      if (base.kind === 'native') { native = base.missingAtTarget ? null : base.name; complete = !base.missingAtTarget; break; }
      if (base.kind === 'unknown') { complete = false; break; }
      if (models.includes(base.model)) { complete = false; break; }
      models.push(base.model);
      cur = base.model;
    }
    if (models.some((m) => m.unparsed.some((u) => !u.declares && !u.legacy))) complete = false;
    model._chain = { models, native, complete };
    return model._chain;
  }

  /** Look a name up on a script and everything it extends, then on the engine base class. */
  lookupMember(model, name) {
    const { models, native, complete } = this.chain(model);
    for (const m of models) {
      const hit = m.own(name);
      if (hit) return { ...hit, source: 'script', complete };
    }
    if (native) {
      const hit = this.facts.resolve(native, name);
      if (hit) return { ...hit, source: 'native', via: hit.via, complete };
    }
    return { kind: null, complete, source: null, native };
  }

  isScriptClass(name) {
    return this.project.classNames.has(name);
  }

  // ---- types ----------------------------------------------------------------

  isNativeClass(name) {
    return this.facts.hasClass(name);
  }

  isValueType(name) {
    return VALUE_TYPES.has(name);
  }

  /** Engine singletons (Input, OS, Engine ...): objects nothing can subclass or extend with scripts. */
  singletons() {
    if (this._singletons) return this._singletons;
    const out = new Map();
    const rec = this.facts.classes['@GlobalScope'];
    if (rec?.p) {
      for (const name of Object.keys(rec.p)) {
        const hit = this.facts.resolve('@GlobalScope', name, { kinds: ['property'] });
        if (hit && this.facts.hasClass(hit.type)) out.set(name, hit.type);
      }
    }
    this._singletons = out;
    return out;
  }

  /** True when a member of this name exists on some engine class at the target version. */
  anyEngineMember(name) {
    return this.facts.memberExists(name);
  }

  /** Every script model in the project, inner classes included (built once). */
  allModels() {
    if (this._models) return this._models;
    const out = [];
    const add = (m) => { out.push(m); for (const inner of m.inner.values()) add(inner); };
    for (const file of this.project.scripts.values()) add(file.model);
    for (const file of this.project.embedded ?? []) add(file.model);
    this._models = out;
    return out;
  }

  /** True when a script that extends `model` (directly or further down) declares `member`: a downcast, not a typo. */
  subclassScriptDeclares(model, member) {
    for (const m of this.allModels()) {
      if (m === model || !m.own(member)) continue;
      if (this.chain(m).models.includes(model)) return true;
    }
    return false;
  }

  /** A script that answers unknown names itself (`_get`, `_set`, `_get_property_list`): any member may exist. */
  hasDynamicMembers(model) {
    return this.chain(model).models.some((m) => m.funcs.has('_get') || m.funcs.has('_set') || m.funcs.has('_get_property_list'));
  }

  /** Subclasses of `cls` (at the target version) that have `member`. */
  subclassesWithMember(cls, member) {
    const key = `${cls}|${member}`;
    let out = this._subclassMembers.get(key);
    if (!out) {
      out = this.facts.classesWithMember(member).filter((c) => c !== cls && this.facts.isSubclassOf(c, cls));
      this._subclassMembers.set(key, out);
    }
    return out;
  }
}
