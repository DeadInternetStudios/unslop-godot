// Things every command needs: how this tool was called, the version, and how a project
// target reads in a sentence.

import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProject } from '../project/godot-config.mjs';
import { findProjectRoot, openProject } from '../project/project.mjs';
import '../rules/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

/** How the user would type this tool again: the bin name, or node and the script's path. */
export function invocation() {
  const script = process.argv[1] ?? 'unslop.mjs';
  if (basename(script).startsWith('unslop-godot')) return 'unslop-godot';
  const rel = relative(process.cwd(), script);
  return `node ${rel && !rel.startsWith('..') ? rel : script}`;
}

export function packageVersion() {
  try {
    return JSON.parse(readFileSync(join(HERE, '..', '..', '..', '..', '..', 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
}

function sourceNote(project) {
  if (project.loose && project.target.source !== 'flag') return '(no project.godot here and no --godot: the newest Godot; pass --godot 4.3 if the code is for that version)';
  switch (project.target.source) {
    case 'project.godot': return '(from project.godot)';
    case 'flag': return '(from --godot)';
    case 'unslop.toml': return '(from .unslop.toml)';
    case 'godot3': return '(a Godot 3 project: checked against the newest Godot 4)';
    default: return '(project.godot names no version: newest facts)';
  }
}

export function targetNote(project) {
  const note = sourceNote(project);
  const target = project.facts.target;
  if (!target.beyond) return note;
  return `${note.slice(0, -1)}; the facts end at ${target.nearest}, so a name missing from them is advice, not an error)`;
}

/**
 * Open what the user named: a project folder, a file in a project, or (with `loose`) code that sits in
 * no project. `scope` is the one file a file argument names inside a real project, else null.
 */
export function openFromArgs(args, { loose = false } = {}) {
  const named = args._[0] ?? (typeof args.opts.project === 'string' ? args.opts.project : null);
  const start = named ?? process.cwd();
  const project = openProject(start, { godot: args.opts.godot, loose });
  if (project.loose && !project.scripts.size && !project.scenes.size) {
    throw new Error(`no project.godot at or above ${resolve(start)}, and no Godot files in it`);
  }
  let scope = null;
  if (!project.loose && named) {
    try {
      if (statSync(named).isFile()) scope = projectFiles(project.root, [resolve(named)]);
    } catch { /* not a path: openProject already said so */ }
  }
  return {
    project,
    scope,
    ctx: { command: invocation(), targetLabel: project.facts.target.label, targetNote: targetNote(project) },
  };
}

/**
 * Paths a person or a model typed after --files, as the project knows them: relative to the folder
 * that holds project.godot, with forward slashes. `res://a.gd`, `./a.gd`, `a.gd` and the absolute
 * path all name the same file. A path outside the project is kept as written (and matches nothing).
 */
export function projectFiles(root, list) {
  return (list ?? []).map((raw) => {
    let p = String(raw).trim().replace(/^res:\/\//, '').replace(/\\/g, '/');
    if (isAbsolute(p)) {
      const rel = relative(root, resolve(p));
      if (!rel.startsWith('..') && !isAbsolute(rel)) p = rel.split(sep).join('/');
    }
    return p.replace(/^(\.\/)+/, '');
  }).filter(Boolean);
}

/**
 * The Godot version a command should answer for, without opening the whole project:
 * `--godot`, else the project that `--project` or the current folder sits in, else nothing
 * (the newest facts). `source` says which, and `root` is the project either way, or null.
 */
export function quickTarget(args, start = process.cwd()) {
  const root = findProjectRoot(args.opts.project ?? start) ?? null;
  if (args.opts.godot) return { version: String(args.opts.godot), source: 'flag', root };
  if (!root) return { version: null, source: 'none', root: null };
  try {
    const config = readProject(readFileSync(join(root, 'project.godot'), 'utf8'));
    if (config.isGodot3) return { version: null, source: 'godot3', root };
    return { version: config.version, source: config.version ? 'project.godot' : 'default', root };
  } catch {
    return { version: null, source: 'none', root };
  }
}
