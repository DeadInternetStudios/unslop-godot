// The Godot 3.6 class reference, names only (facts/godot3.json.gz, built by tools/build-godot3.mjs).
//
// It answers one question the Godot 4 facts cannot: "was this name ever real?". A member that
// is in no Godot 4 version but is in Godot 3.6 is Godot 3 code, the usual output of a model
// trained on years of old tutorials. A member that is in neither was made up.

const KINDS = { m: 'method', p: 'property', s: 'signal', c: 'constant' };

export class Godot3 {
  constructor(data) {
    this.tag = data.tag;
    this.commit = data.commit;
    this.classes = Object.assign(Object.create(null), data.classes); // `constructor` is a name like any other
    this._byMember = null;
  }

  hasClass(name) {
    return Object.hasOwn(this.classes, name);
  }

  /** `name` and its base classes in Godot 3.6, nearest first. */
  ancestors(name) {
    const out = [];
    const seen = new Set();
    let cur = name;
    while (cur && this.hasClass(cur) && !seen.has(cur)) {
      seen.add(cur);
      out.push(cur);
      cur = this.classes[cur].i;
    }
    return out;
  }

  /** `{ owner, kind }` when `cls` or a base class had a member `name` in Godot 3.6; otherwise null. */
  member(cls, name) {
    for (const c of this.ancestors(cls)) {
      const rec = this.classes[c];
      for (const key of Object.keys(KINDS)) {
        if (rec[key]?.includes(name)) return { owner: c, kind: KINDS[key] };
      }
    }
    return null;
  }

  /** Every class that declares `name`, as `[{ owner, kind }]`. */
  classesWithMember(name) {
    if (!this._byMember) {
      this._byMember = new Map();
      for (const [cls, rec] of Object.entries(this.classes)) {
        for (const key of Object.keys(KINDS)) {
          for (const n of rec[key] ?? []) {
            let list = this._byMember.get(n);
            if (!list) this._byMember.set(n, (list = []));
            list.push({ owner: cls, kind: KINDS[key] });
          }
        }
      }
    }
    return this._byMember.get(name) ?? [];
  }
}
