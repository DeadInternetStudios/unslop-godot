// Opening a Godot project: finding the root, reading project.godot, listing the
// files that matter and indexing every script, so rules can ask "is this class
// or member declared anywhere in the project" before they call something wrong.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { Facts, parseVersion } from '../facts.mjs';
import { buildModel } from '../analysis/model.mjs';
import { forEachChild, parseGDScript } from '../gdscript/parser.mjs';
import { readProject } from './godot-config.mjs';

const SKIP_DIRS = new Set(['.git', '.godot', '.import', '.mono', '.vs', '.idea', '.vscode', 'node_modules', '.svn', '.hg', '.100x', '.unslop', '.claude', '.cursor', '.agents', 'build', 'export']);
export const TEXT_EXTENSIONS = new Set(['.gd', '.tscn', '.tres', '.gdshader', '.gdshaderinc', '.cs', '.godot', '.cfg', '.import', '.gdextension']);

export function sha1(text) {
  return createHash('sha1').update(text).digest('hex');
}

/** Walk up from `start` to the folder that holds project.godot. */
export function findProjectRoot(start) {
  let dir = resolve(start);
  if (existsSync(dir) && statSync(dir).isFile()) dir = dirname(dir);
  for (;;) {
    if (existsSync(join(dir, 'project.godot'))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export function toRes(rel) {
  return `res://${rel.split(sep).join('/')}`;
}

/**
 * Every file under the project, in path order. A folder with a `.gdignore` is hidden from the
 * editor but its scripts still load by path (`preload("res://tools/x.gd")`), so its files are
 * listed and the folder is recorded in `.ignoredDirs`.
 */
function listFiles(root, { includeAddons = true } = {}) {
  const out = [];
  out.ignoredDirs = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    if (dir !== root && entries.some((e) => e.name === '.gdignore')) out.ignoredDirs.push(dir + sep);
    for (const e of entries) {
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        if (!includeAddons && dir === root && e.name === 'addons') continue;
        stack.push(join(dir, e.name));
      } else if (e.isFile()) {
        out.push(join(dir, e.name));
      }
    }
  }
  out.sort();
  return out;
}

export class ScriptFile {
  constructor(project, abs, src) {
    this.abs = abs;
    this.rel = relative(project.root, abs).split(sep).join('/');
    this.res = `res://${this.rel}`;
    this.src = src;
    this.hash = sha1(src);
    this.thirdParty = this.rel.startsWith('addons/');
    /** In a folder the editor ignores: loads by path, but its class_name is never registered. */
    this.gdignored = project.allFiles.ignoredDirs.some((d) => abs.startsWith(d));
    this.ast = parseGDScript(src);
    this.model = buildModel(this.ast, { path: this.res });
    this.project = project;
  }

  /** How badly the file parses: syntax errors plus statements the parser could only keep as tokens. */
  get health() {
    if (this._health === undefined) {
      let unparsed = 0;
      const visit = (node) => {
        if (node.type === 'Unparsed') unparsed++;
        forEachChild(node, visit);
      };
      for (const stmt of this.ast.body) visit(stmt);
      this._health = (this.ast.errors?.length ?? 0) + (this.ast.lexErrors?.length ?? 0) + unparsed;
    }
    return this._health;
  }

  lineText(line) {
    const starts = this.ast.lineStarts;
    const s = starts[line - 1];
    if (s === undefined) return '';
    const e = starts[line] === undefined ? this.src.length : starts[line] - 1;
    return this.src.slice(s, e).replace(/\r$/, '');
  }

  /** 1-based line and column of a source offset. */
  position(offset) {
    const starts = this.ast.lineStarts;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return { line: lo + 1, col: offset - starts[lo] + 1 };
  }
}

export class Project {
  constructor(root, options = {}) {
    this.root = root;
    this.options = options;
    this.configText = readFileSync(join(root, 'project.godot'), 'utf8');
    this.config = readProject(this.configText);
    this.allFiles = listFiles(root);
    this.scripts = new Map(); // res path -> ScriptFile
    this.classNames = new Map(); // class_name -> ScriptFile
    this.autoloads = new Map(); // name -> { path, script, singleton }
    this.declared = new Set(); // every member name declared by any project script
    this.target = this.pickTarget(options);
    this.facts = options.facts ?? Facts.load({ target: this.target.version ?? undefined });
    this.indexScripts();
  }

  pickTarget({ godot }) {
    if (godot) {
      const v = parseVersion(godot);
      if (!v) throw new Error(`not a Godot version: ${godot}`);
      return { version: v.text, source: 'flag' };
    }
    if (this.config.isGodot3) return { version: null, source: 'godot3' };
    if (this.config.version) return { version: this.config.version, source: 'project.godot' };
    return { version: null, source: 'default' };
  }

  indexScripts() {
    for (const abs of this.allFiles) {
      if (!abs.endsWith('.gd')) continue;
      let src;
      try { src = this.readText(abs); } catch { continue; }
      const file = new ScriptFile(this, abs, src);
      this.scripts.set(file.res, file);
      if (file.model.className && !file.gdignored) this.classNames.set(file.model.className, file);
      this.collectDeclared(file.model);
    }
    this.indexEmbeddedScripts();
    this.indexForeignScripts();
    for (const [name, a] of this.config.autoloads) {
      const script = this.scripts.get(a.path) ?? null;
      this.autoloads.set(name, { ...a, script });
    }
  }

  /** C# scripts attach members GDScript cannot see; every word in them counts as declared. */
  indexForeignScripts() {
    for (const abs of this.allFiles) {
      if (!abs.endsWith('.cs')) continue;
      let text;
      try { text = this.readText(abs); } catch { continue; }
      for (const m of text.matchAll(/[A-Za-z_]\w*/g)) this.declared.add(m[0]);
    }
  }

  /** Scripts stored inside scenes and resources (`script/source = "..."`) declare members too. */
  indexEmbeddedScripts() {
    this.embedded = [];
    for (const abs of this.allFiles) {
      if (!abs.endsWith('.tscn') && !abs.endsWith('.tres')) continue;
      let text;
      try { text = this.readText(abs); } catch { continue; }
      if (!text.includes('script/source')) continue;
      for (const m of text.matchAll(/^script\/source = "((?:[^"\\]|\\.)*)"/gm)) {
        const src = m[1].replace(/\\(["\\nt])/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
        const file = new ScriptFile(this, `${abs}#embedded${this.embedded.length}`, src);
        this.embedded.push(file);
        this.collectDeclared(file.model);
      }
    }
  }

  collectDeclared(model) {
    for (const map of [model.vars, model.consts, model.funcs, model.signals, model.enums, model.enumValues, model.namedEnumValues, model.salvaged]) {
      for (const name of map.keys()) this.declared.add(name);
    }
    for (const inner of model.inner.values()) {
      this.declared.add(inner.name);
      this.collectDeclared(inner);
    }
  }

  get files() {
    return this.allFiles;
  }

  filesWithExtension(ext) {
    return this.allFiles.filter((f) => f.endsWith(ext));
  }

  rel(abs) {
    return relative(this.root, abs).split(sep).join('/');
  }

  /** File text, from the in-memory `overlay` (path to text) when a caller supplies one: fix tries a patch before it writes it. */
  readText(abs) {
    const over = this.options.overlay?.get(abs);
    return over !== undefined ? over : readFileSync(abs, 'utf8');
  }

  /**
   * Scripts to report on: the project's own, not addons, and not in folders the editor ignores
   * (a `.gdignore` marks reference or tooling code that is not part of the game).
   */
  ownScripts({ includeIgnored = this.options.includeIgnored } = {}) {
    return [...this.scripts.values()].filter((s) => !s.thirdParty && (includeIgnored || !s.gdignored));
  }
}

export function openProject(startPath, options = {}) {
  const root = findProjectRoot(startPath);
  if (!root) throw new Error(`no project.godot found at or above ${resolve(startPath)}`);
  return new Project(root, options);
}
