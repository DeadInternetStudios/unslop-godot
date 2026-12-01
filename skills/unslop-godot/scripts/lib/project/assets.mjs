// What files the project has, by `res://` path: exact lookups, lookups that ignore letter
// case (a path that works on Windows and macOS but not in an export or on Linux), and the
// `uid://` ids that let Godot find a file that moved.

import { readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';

const UID_RE = /uid\s*=\s*"(uid:\/\/[^"]+)"/;

export class Assets {
  constructor(project) {
    this.project = project;
    this.exact = new Set(); // res:// paths
    this.folded = new Map(); // lowercase res path -> real res paths
    this.byName = new Map(); // file name -> res paths
    this.dirs = new Set(['res://']);
    for (const abs of project.allFiles) {
      const rel = relative(project.root, abs).split(sep).join('/');
      const res = `res://${rel}`;
      this.exact.add(res);
      const low = res.toLowerCase();
      if (!this.folded.has(low)) this.folded.set(low, []);
      this.folded.get(low).push(res);
      const name = rel.slice(rel.lastIndexOf('/') + 1);
      if (!this.byName.has(name)) this.byName.set(name, []);
      this.byName.get(name).push(res);
      for (let i = rel.indexOf('/'); i !== -1; i = rel.indexOf('/', i + 1)) this.dirs.add(`res://${rel.slice(0, i)}`);
    }
    this._uids = null;
  }

  has(res) {
    return this.exact.has(res) || this.dirs.has(res.replace(/\/$/, '')) || this.dirs.has(res);
  }

  hasFile(res) {
    return this.exact.has(res);
  }

  /**
   * The `res://` form of a path from a setting such as run/main_scene, which Godot also reads
   * without the prefix ("pong.tscn"); null for anything that is not a file of the project.
   */
  localize(path) {
    if (path.startsWith('res://')) return path;
    if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(path) || path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return null;
    return `res://${path.replace(/^\.\//, '')}`;
  }

  /** The real path when `res` differs from a file's name only in letter case. */
  otherCase(res) {
    const hits = (this.folded.get(res.toLowerCase()) ?? []).filter((p) => p !== res);
    return hits.length === 1 ? hits[0] : null;
  }

  /** Files with the same name somewhere else: the likely target of a path to a file that moved. */
  sameName(res) {
    const name = res.slice(res.lastIndexOf('/') + 1);
    return (this.byName.get(name) ?? []).filter((p) => p !== res);
  }

  /** `uid://...` -> res path, from scene headers, `.import` files and `.uid` files. Built the first time it is asked for. */
  uidTarget(uid) {
    if (!this._uids) {
      this._uids = new Map();
      for (const abs of this.project.allFiles) {
        const rel = relative(this.project.root, abs).split(sep).join('/');
        try {
          if (abs.endsWith('.tscn') || abs.endsWith('.tres')) {
            const scene = this.project.scenes.get(`res://${rel}`);
            const m = UID_RE.exec(scene ? scene.src.slice(0, 400) : readFileSync(abs, 'utf8').slice(0, 400));
            if (m) this._uids.set(m[1], `res://${rel}`);
          } else if (abs.endsWith('.import')) {
            const m = UID_RE.exec(readFileSync(abs, 'utf8'));
            if (m) this._uids.set(m[1], `res://${rel.slice(0, -'.import'.length)}`);
          } else if (abs.endsWith('.uid')) {
            const text = readFileSync(abs, 'utf8').trim();
            if (text.startsWith('uid://')) this._uids.set(text, `res://${rel.slice(0, -'.uid'.length)}`);
          }
        } catch { /* a file that cannot be read has no id to offer */ }
      }
    }
    return this._uids.get(uid) ?? null;
  }
}
