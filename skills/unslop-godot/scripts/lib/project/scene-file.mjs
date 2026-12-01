// A .tscn or .tres file in the project, parsed once and only when something asks.

import { parseScene } from './scene.mjs';
import { TextFile } from './text-file.mjs';

export class SceneFile extends TextFile {
  get parsed() {
    return (this._parsed ??= parseScene(this.src));
  }

  /** How badly the file reads: lines the reader could not make sense of. A patch must not raise it. */
  get health() {
    return this.parsed.errors.length;
  }

  get isScene() {
    return this.rel.endsWith('.tscn');
  }
}
