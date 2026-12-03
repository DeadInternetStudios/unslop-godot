// A file the scanner can point at: its text, its place in the project and a way to turn an
// offset into a line and column. Scripts, scenes and project.godot all use it, so a finding
// reads the same whichever kind of file it is about.

import { createHash } from 'node:crypto';
import { relative, sep } from 'node:path';
import { lineStartsOf } from './scene.mjs';

export function sha1(text) {
  return createHash('sha1').update(text).digest('hex');
}

export class TextFile {
  constructor(project, abs, src, { rel } = {}) {
    this.project = project;
    this.abs = abs;
    this.rel = rel ?? relative(project.root, abs).split(sep).join('/');
    this.res = `res://${this.rel}`;
    this.src = src;
    this.hash = sha1(src);
    this.thirdParty = this.rel.startsWith('addons/');
    this.gdignored = project.allFiles.ignoredDirs.some((d) => abs.startsWith(d));
  }

  get lineStarts() {
    return (this._lineStarts ??= lineStartsOf(this.src));
  }

  /** Comment lines (`; text`), for `; unslop:ignore` in scenes and project.godot. */
  get comments() {
    if (!this._comments) {
      this._comments = [];
      const starts = this.lineStarts;
      for (let i = 0; i < starts.length; i++) {
        const text = this.lineText(i + 1);
        const t = text.trimStart();
        if (t.startsWith(';')) this._comments.push({ text: t, line: i + 1, standalone: true });
      }
    }
    return this._comments;
  }

  lineText(line) {
    const starts = this.lineStarts;
    const s = starts[line - 1];
    if (s === undefined) return '';
    const e = starts[line] === undefined ? this.src.length : starts[line] - 1;
    return this.src.slice(s, e).replace(/\r$/, '');
  }

  /** 1-based line and column of a source offset. */
  position(offset) {
    const starts = this.lineStarts;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    // An editor's byte order mark sits before the first character of line 1 and is no column of it.
    const mark = lo === 0 && this.src.charCodeAt(0) === 0xfeff ? 1 : 0;
    return { line: lo + 1, col: Math.max(1, offset - starts[lo] + 1 - mark) };
  }
}
