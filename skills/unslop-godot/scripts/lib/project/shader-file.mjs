// A .gdshader or .gdshaderinc file in the project: text, read as shader code by the rules
// that ask for it.

import { TextFile } from './text-file.mjs';

export class ShaderFile extends TextFile {
  /** `// ...` comments, for `// unslop:ignore V007` (a whole line, or after code). */
  get comments() {
    if (!this._comments) {
      this._comments = [];
      const starts = this.lineStarts;
      for (let i = 0; i < starts.length; i++) {
        const text = this.lineText(i + 1);
        const at = text.indexOf('//');
        if (at !== -1) this._comments.push({ text: text.slice(at), line: i + 1, standalone: text.slice(0, at).trim() === '' });
      }
    }
    return this._comments;
  }

  /** Shaders have no parser to complain, so a patch cannot make one parse worse. */
  get health() {
    return 0;
  }

  get isShader() {
    return true;
  }
}
