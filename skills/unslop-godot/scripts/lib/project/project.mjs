// Opening a Godot project: finding the root, reading project.godot, listing the
// files that matter and indexing every script, so rules can ask "is this class
// or member declared anywhere in the project" before they call something wrong.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { Facts, parseVersion } from '../facts.mjs';
import { buildModel } from '../analysis/model.mjs';
import { forEachChild, parseGDScript } from '../gdscript/parser.mjs';
import { Assets } from './assets.mjs';
import { readProject } from './godot-config.mjs';
import { SceneFile } from './scene-file.mjs';
import { ShaderFile } from './shader-file.mjs';
import { SceneTrees } from './scene-tree.mjs';
import { sha1, TextFile } from './text-file.mjs';
import { readUnslopConfig } from './unslop-config.mjs';

const SKIP_DIRS = new Set(['.git', '.godot', '.import', '.mono', '.vs', '.idea', '.vscode', 'node_modules', '.svn', '.hg', '.100x', '.unslop', '.claude', '.cursor', '.agents', 'build', 'export']);
/** The most directory entries a folder of loose files is read for before the walk stops and says so. UNSLOP_LOOSE_LIMIT changes it. */
export function looseLimit() {
  const n = Number(process.env.UNSLOP_LOOSE_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : 20_000;
}
/** The files a scan reads, as far as a link to one matters. */
const LINKED_KINDS = /\.(?:gd|tscn|tres|gdshader|gdshaderinc)$/;
export const TEXT_EXTENSIONS = new Set(['.gd', '.tscn', '.tres', '.gdshader', '.gdshaderinc', '.cs', '.godot', '.cfg', '.import', '.gdextension']);

export { sha1 };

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
 * listed and the folder is recorded in `.ignoredDirs`. With `skipProjects` (loose files), a folder
 * that holds its own project.godot is a project of its own: it is left out and recorded in
 * `.nestedProjects`, because its files belong to another Godot version and other autoloads.
 * Folders are read breadth first, so the files nearest the top come first. With a `limit` the walk
 * stops after that many directory entries and sets `.truncated`: a folder of loose files is a
 * guess at what the person meant, and `/tmp` or a home folder must not take minutes to answer.
 * A symbolic link is not followed (a link that points back up would never end). One that leads to
 * a script, scene, shader or folder outside the project is recorded in `.links`, because what it
 * leads to goes unread; a link to something inside the project is read by its real path.
 */
function listFiles(root, { skipProjects = false, limit = Infinity } = {}) {
  const out = [];
  out.ignoredDirs = [];
  out.nestedProjects = [];
  out.links = [];
  out.truncated = false;
  const queue = [root];
  let seen = 0;
  let realRoot = null;
  const leadsOutside = (abs) => {
    try {
      realRoot ??= realpathSync(root);
      const real = realpathSync(abs);
      return real !== realRoot && !real.startsWith(realRoot + sep);
    } catch {
      return false; // a link to nothing: there is nothing unread
    }
  };
  for (let i = 0; i < queue.length; i++) {
    const dir = queue[i];
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    seen += entries.length;
    if (seen > limit) { out.truncated = true; break; }
    if (dir !== root && entries.some((e) => e.name === '.gdignore')) out.ignoredDirs.push(dir + sep);
    for (const e of entries) {
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        const sub = join(dir, e.name);
        if (skipProjects && existsSync(join(sub, 'project.godot'))) {
          out.nestedProjects.push(sub);
          continue;
        }
        queue.push(sub);
      } else if (e.isFile()) {
        out.push(join(dir, e.name));
      } else if (e.isSymbolicLink() && !skipProjects && !SKIP_DIRS.has(e.name)) {
        const abs = join(dir, e.name);
        let kind = null;
        try {
          const target = statSync(abs);
          kind = target.isDirectory() ? 'folder' : target.isFile() && LINKED_KINDS.test(e.name) ? 'file' : null;
        } catch { /* a link to nothing */ }
        if (kind && leadsOutside(abs)) out.links.push({ abs, folder: kind === 'folder' });
      }
    }
  }
  out.sort();
  return out;
}

/** The folders under `root` that hold a project.godot of their own, as paths below `root`. The walk stops at the loose-file limit. */
export function projectsUnder(root) {
  const found = listFiles(root, { skipProjects: true, limit: looseLimit() });
  return found.nestedProjects.map((abs) => relative(root, abs).split(sep).join('/')).sort();
}

export class ScriptFile extends TextFile {
  constructor(project, abs, src) {
    super(project, abs, src);
    this.ast = parseGDScript(src);
    this.model = buildModel(this.ast, { path: this.res });
  }

  get lineStarts() {
    return this.ast.lineStarts;
  }

  get comments() {
    return this.ast.comments;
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
}

/**
 * A Godot project, or loose files. Pasted code has no project.godot: with `options.loose` the
 * folder (or just the one file in `options.fileList`) is read as a project with an empty
 * project.godot, and the rules that need the real one stay out (`needsProject`).
 */
export class Project {
  constructor(root, options = {}) {
    this.root = root;
    this.options = options;
    this.loose = !!options.loose;
    this.looseLimit = options.looseLimit ?? looseLimit();
    this.configText = this.loose ? '' : readFileSync(join(root, 'project.godot'), 'utf8');
    this.config = readProject(this.configText);
    this.userConfig = this.loose ? null : readUnslopConfig(root); // .unslop.toml, or null
    this.allFiles = options.fileList
      ? Object.assign([...options.fileList], { ignoredDirs: [], nestedProjects: [], links: [], truncated: false })
      : listFiles(root, { skipProjects: this.loose, limit: this.loose ? this.looseLimit : Infinity });
    this.truncated = this.allFiles.truncated; // loose files only: the walk stopped before it had seen everything
    this.nestedProjects = this.allFiles.nestedProjects.map((abs) => relative(root, abs).split(sep).join('/')).sort(); // loose files only: the projects left out
    this.symlinks = this.allFiles.links.map(({ abs, folder }) => relative(root, abs).split(sep).join('/') + (folder ? '/' : '')).sort(); // links the walk did not follow, leading outside the project
    this.configFile = new TextFile(this, join(root, 'project.godot'), this.configText, { rel: 'project.godot' });
    this.scripts = new Map(); // res path -> ScriptFile
    this.scenes = new Map(); // res path -> SceneFile (.tscn and .tres)
    this.shaders = new Map(); // res path -> ShaderFile (.gdshader and .gdshaderinc)
    this.classNames = new Map(); // class_name -> ScriptFile (the last one, when several scripts claim the name)
    this.duplicateClassNames = new Map(); // class_name -> every ScriptFile that claims it, for names more than one script claims
    this.autoloads = new Map(); // name -> { path, script, singleton }
    this.declared = new Set(); // every member name declared by any project script
    this.target = this.pickTarget(options);
    this.facts = options.facts ?? Facts.load({ target: this.target.version ?? undefined });
    this.indexScenes();
    this.indexShaders();
    this.indexScripts();
  }

  /** Every .tscn and .tres, read once. Parsing waits until a rule asks for `parsed`. */
  indexScenes() {
    for (const abs of this.allFiles) {
      if (!abs.endsWith('.tscn') && !abs.endsWith('.tres')) continue;
      let src;
      try { src = this.readText(abs); } catch { continue; }
      const file = new SceneFile(this, abs, src);
      this.scenes.set(file.res, file);
    }
  }

  /** Every .gdshader and .gdshaderinc, read once. */
  indexShaders() {
    for (const abs of this.allFiles) {
      if (!abs.endsWith('.gdshader') && !abs.endsWith('.gdshaderinc')) continue;
      let src;
      try { src = this.readText(abs); } catch { continue; }
      const file = new ShaderFile(this, abs, src);
      this.shaders.set(file.res, file);
    }
  }

  pickTarget({ godot }) {
    if (godot) {
      const v = parseVersion(godot);
      if (!v) throw new Error(`"${godot}" is not a Godot version. Write the number, for example 4.3 or 4.2.2.`);
      return { version: v.text, source: 'flag' };
    }
    if (this.userConfig?.target) return { version: parseVersion(this.userConfig.target).text, source: 'unslop.toml' };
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
      if (file.model.className && !file.gdignored) {
        const prior = this.classNames.get(file.model.className);
        if (prior) {
          const claimants = this.duplicateClassNames.get(file.model.className) ?? [prior];
          claimants.push(file);
          this.duplicateClassNames.set(file.model.className, claimants);
        }
        this.classNames.set(file.model.className, file);
      }
      this.collectDeclared(file.model);
    }
    this.indexEmbeddedScripts();
    this.indexForeignScripts();
    for (const [name, a] of this.config.autoloads) {
      const script = this.scripts.get(a.path) ?? null;
      this.autoloads.set(name, { ...a, script });
    }
  }

  /** The script a global class_name stands for, or null when none has it or several claim it (which one the engine keeps is not for us to guess). */
  globalClass(name) {
    return this.duplicateClassNames.has(name) ? null : this.classNames.get(name) ?? null;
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
    for (const scene of this.scenes.values()) {
      if (!scene.src.includes('script/source')) continue;
      for (const m of scene.src.matchAll(/^script\/source = "((?:[^"\\]|\\.)*)"/gm)) {
        const src = m[1].replace(/\\(["\\nt])/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
        const file = new ScriptFile(this, `${scene.abs}#embedded${this.embedded.length}`, src);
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

  /** What a command passes to `openProject` to read this project again (a patched copy, for instance). */
  get openOptions() {
    return { loose: this.loose, fileList: this.options.fileList };
  }

  /** The script or scene at a `res://` path, or null. Fixes read and patch these. */
  fileAt(res) {
    return this.scripts.get(res) ?? this.scenes.get(res) ?? this.shaders.get(res) ?? null;
  }

  /**
   * The plugins project.godot turns on whose `plugin.cfg` is not in the project, as `{ path, folder, name }`
   * (`res://addons/gut/plugin.cfg`, `res://addons/gut`, `gut`). A clone can lack its addons, and
   * then every class they bring is missing from this copy. Pasted files have no project.godot, so none.
   */
  get missingPlugins() {
    if (this._missingPlugins) return this._missingPlugins;
    const missing = [];
    for (const { path } of this.config.editorPlugins) {
      const res = this.assets.localize(path);
      const addon = res && /^res:\/\/addons\/([^/]+)\/./.exec(res);
      if (!addon || this.assets.hasFile(res)) continue; // not an addon of the project, or it is here
      missing.push({ path: res, folder: `res://addons/${addon[1]}`, name: addon[1] });
    }
    return (this._missingPlugins = missing);
  }

  /** The project's files by `res://` path, exact and ignoring case, plus `uid://` ids. */
  get assets() {
    return (this._assets ??= new Assets(this));
  }

  /** Expanded scene trees (instances and inheritance resolved), built when first asked for. */
  get trees() {
    return (this._trees ??= new SceneTrees(this));
  }

  filesWithExtension(ext) {
    return this.allFiles.filter((f) => f.endsWith(ext));
  }

  /** True when the project has C# or a GDExtension, so a name GDScript does not know can still come from there. Worked out once. */
  get hasForeignCode() {
    return (this._foreign ??= this.allFiles.some((f) => f.endsWith('.cs') || f.endsWith('.gdextension')));
  }

  /**
   * How many C# and GDExtension files are the project's own: not in `addons/`, and not in the build folders `bin` and `obj`.
   * The scan reads neither, so a project that has some is only partly covered by a clean scan. Worked out once.
   */
  get foreignFiles() {
    return (this._foreignFiles ??= (() => {
      const own = (abs) => !/^addons\/|(^|\/)(bin|obj)\//.test(this.rel(abs));
      const count = (ext) => this.allFiles.filter((f) => f.endsWith(ext) && own(f)).length;
      return { csharp: count('.cs'), gdextension: count('.gdextension') };
    })());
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

  /** The project's own shader files, by the same rule as `ownScripts`. */
  ownShaders({ includeIgnored = this.options.includeIgnored } = {}) {
    return [...this.shaders.values()].filter((s) => !s.thirdParty && (includeIgnored || !s.gdignored));
  }

  /** The project's own scenes and resources, by the same rule as `ownScripts`. */
  ownScenes({ includeIgnored = this.options.includeIgnored } = {}) {
    return [...this.scenes.values()].filter((s) => !s.thirdParty && (includeIgnored || !s.gdignored));
  }
}

/**
 * The project that holds `startPath`. With `options.loose`, a path that sits in no project opens as
 * loose files: a file alone, a folder with everything under it. `fileList` (absolute paths) opens only those files.
 */
export function openProject(startPath, options = {}) {
  const root = findProjectRoot(startPath);
  if (root) return new Project(root, { ...options, loose: false, fileList: undefined }); // a real project is never read as loose files
  const abs = resolve(startPath);
  if (!options.loose || (!existsSync(abs) && !options.fileList)) throw new Error(`no project.godot found at or above ${abs}`);
  if (options.fileList) return new Project(abs, { ...options, loose: true });
  if (statSync(abs).isFile()) return new Project(dirname(abs), { ...options, loose: true, fileList: [abs] });
  return new Project(abs, { ...options, loose: true });
}
