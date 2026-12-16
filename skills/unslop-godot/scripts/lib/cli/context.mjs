// Things every command needs: how this tool was called, the version, and how a project
// target reads in a sentence.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProject } from '../project/godot-config.mjs';
import { findProjectRoot, openProject, projectsUnder } from '../project/project.mjs';
import '../rules/index.mjs';
import { STATE_FILE } from '../state.mjs';
import { editDistance, nearest } from '../util/distance.mjs';
import { listHint } from './args.mjs';
import { SPECS } from './specs.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

/** How the user would type this tool again: the bin name, or node and the script's path. */
export function invocation() {
  const script = process.argv[1] ?? 'unslop.mjs';
  if (basename(script).startsWith('unslop-godot')) return 'unslop-godot';
  const rel = relative(process.cwd(), script);
  return `node ${typedPath(rel && !rel.startsWith('..') ? rel : script)}`;
}

/** A path as it is typed after a command: plain when it can be, in quotes when it has a space or another character the shell reads. */
export function typedPath(path) {
  // Windows treats directory separators literally, even inside quotes. A
  // POSIX escape here would turn each separator into two in a pasted command.
  if (process.platform === 'win32' && path.includes('\\')) {
    return /^[\w@%+=:,./~\\-]+$/.test(path) ? path : `"${path.replace(/(["$`])/g, '`$1')}"`;
  }
  return /^[\w@%+=:,./~-]+$/.test(path) ? path : `"${path.replace(/(["\\$`])/g, '\\$1')}"`;
}

const COMMAND_WORDS = 'scan|upgrade|check|probe|fix|report|backup|restore|rules|explain|lookup|facts|version|init|doctor|mcp|hook';

/**
 * Text that names a command by the tool's name (`unslop-godot lookup X`), with the command as it is typed on this
 * machine: the page, the catalog and the usage lines are written once, and a reader copies what runs.
 */
export function typedCommands(text) {
  const typed = invocation();
  return typed === 'unslop-godot' ? text : String(text).replace(new RegExp(`\\bunslop-godot (?=(?:${COMMAND_WORDS})\\b)`, 'g'), `${typed} `);
}

// What narrows a command to some files or to one Godot version. The next command needs the same words, or it acts on more than this one looked at.
const CARRIED = ['godot', 'files', 'only', 'rules', 'skip', 'workspace'];

/**
 * A command a person types after this one (`fix --backup`), written to act on what this one looked at:
 * the project or file that was named, and the options above where the next command takes them. Typed
 * from the folder the person is in with nothing named, the bare words are all it needs.
 */
export function nextCommand(args, words) {
  const spec = SPECS[words.split(' ')[0]];
  const takes = new Set([...(spec?.flags ?? []), ...(spec?.multi ?? []), ...(spec?.known ?? [])]);
  const named = args._[0] || (typeof args.opts.project === 'string' ? args.opts.project : '');
  const kept = CARRIED.filter((key) => takes.has(key) && args.opts[key] !== undefined && args.opts[key] !== true && args.opts[key]?.length !== 0);
  const options = kept.map((key) => `--${key} ${typedPath([args.opts[key]].flat().join(','))}`);
  return [invocation(), words, named && typedPath(named), ...options].filter(Boolean).join(' ');
}

let versionOfThisCopy;

/**
 * The version of this copy of the tool. `SKILL.md` carries it in its front matter, and every way of installing the skill puts that file
 * beside the scripts, so a folder copied on its own still knows what it is. `package.json` is the fallback for a checkout that lost it.
 */
export function packageVersion() {
  if (versionOfThisCopy) return versionOfThisCopy;
  const skillRoot = join(HERE, '..', '..', '..');
  try {
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(join(skillRoot, 'SKILL.md'), 'utf8'))?.[1] ?? '';
    const found = /^[ \t]+version:[ \t]*"?([\w.+-]+)"?[ \t]*$/m.exec(front)?.[1];
    if (found) return (versionOfThisCopy = found);
  } catch { /* no SKILL.md beside the scripts: try the package */ }
  try {
    return (versionOfThisCopy = JSON.parse(readFileSync(join(skillRoot, '..', '..', 'package.json'), 'utf8')).version);
  } catch {
    return 'unknown';
  }
}

function sourceNote(project) {
  if (project.loose && project.target.source !== 'flag') return '(no project.godot here and no --godot: the newest Godot; pass --godot 4.3 if the code is for that version)';
  const damaged = !!project.config.refusal; // a file Godot refuses to load says little about the version
  switch (project.target.source) {
    case 'project.godot': return damaged ? '(from project.godot, which has a line Godot cannot read: see P005)' : '(from project.godot)';
    case 'flag': return '(from --godot)';
    case 'unslop.toml': return '(from .unslop.toml)';
    case 'godot3': return '(a Godot 3 project: checked against the newest Godot 4)';
    default: return damaged ? '(project.godot cannot be read, so no version is known: newest facts)' : '(project.godot names no version: newest facts)';
  }
}

/** True while the project has no `.unslop/state.json`: the first command that keeps a note of its run creates it. */
export const noStateYet = (project) => !existsSync(join(project.root, STATE_FILE));

/**
 * What to tell a person the first time `scan`, `check` or `probe` writes into a project they asked it to read:
 * what file, why, and how to stop it. It goes to standard error, after the command's own output.
 */
export function stateNote(ctx) {
  return `Kept a note of this run in .unslop/state.json (git ignores it), so \`${ctx.cmd('report')}\` can say what a fix changed. UNSLOP_NO_STATE=1 stops it.\n`;
}

/** ` (newer than the facts: answering for 4.7.2)` when the version asked about is outside what the facts cover, else nothing. */
export function factsNote(facts) {
  const target = facts.target;
  if (target.known !== false) return '';
  return ` (${target.beyond ? 'newer' : 'older'} than the facts: answering for ${target.nearest})`;
}

export function targetNote(project) {
  const note = sourceNote(project);
  const target = project.facts.target;
  if (!target.beyond) return note;
  return `${note.slice(0, -1)}; the facts end at ${target.nearest}, so a name missing from them is advice, not an error)`;
}

/** `a, b and 3 more`: a few names of a long list. */
function nameSome(names, shown = 4) {
  if (names.length <= shown) return names.join(', ');
  return `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`;
}

/** The loose folder's projects as the sentence a person needs: what was left out, and the command that scans one. */
function projectsBelow(project, command) {
  const names = project.nestedProjects ?? [];
  const first = relative(process.cwd(), join(project.root, names[0])).split(sep).join('/') || '.';
  return {
    names,
    list: nameSome(names),
    next: `${invocation()} ${command} ${first}`,
    count: names.length === 1 ? 'a Godot project is' : `${names.length} Godot projects are`,
  };
}

/** This folder is the unslop-godot repository itself, from its root or any folder inside it (the check `openFromArgs` makes), else null. */
export function repoRootAt(start) {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'skills', 'unslop-godot', 'scripts', 'unslop.mjs'))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

/** What to tell someone who ran the tool where there is no project: the projects below, or where to run it. */
export function noProjectNote(start, command = 'scan') {
  const abs = resolve(start);
  const repo = repoRootAt(abs);
  // The tool's own checkout: fixtures below it are not a first user's project. Name the demo and stop.
  if (repo && existsSync(join(repo, 'examples', 'slop-arena', 'project.godot'))) return `This folder is the unslop-godot repository, not a Godot project. Try the demo: ${invocation()} ${command} examples/slop-arena`;
  const names = projectsUnder(abs);
  if (!names.length) return `No project.godot at or above ${abs}. Run this in a Godot project folder, or name one: ${invocation()} ${command} <path>`;
  const below = projectsBelow({ root: abs, nestedProjects: names }, command);
  return `No project.godot at or above ${abs}, but ${below.count} below it: ${below.list}. Run it on one: ${below.next}`;
}

/**
 * Open what the user named: a project folder, a file in a project, or (with `loose`) code that sits in
 * no project. `scope` is the one file a file argument names inside a real project, else null. A loose
 * folder that holds Godot projects leaves them out: their files belong to the version they name.
 */
export function openFromArgs(args, { loose = false, command = 'scan' } = {}) {
  const named = args._[0] ?? (typeof args.opts.project === 'string' ? args.opts.project : null);
  const start = named ?? process.cwd();
  if (named && !existsSync(resolve(named))) throw new Error(`${named} is not a file or folder.${listHint(args.afterList?.get(0))}`);
  if (named && args.opts.files?.length && statSync(resolve(named)).isFile()) throw new Error(`${named} and --files both name files. Use one: the path, or --files with a comma separated list (--files a.gd,b.gd).`);
  const project = openProject(start, { godot: args.opts.godot, loose });
  // The one loose folder that is never the user's code: this tool's own repository, from
  // its root or any folder inside it. A scan there reports on fixtures and examples as if
  // they were a game (hundreds of findings), and a fix there edits them. A project that
  // vendors the skill has a project.godot, so it never reaches this line.
  if (project.loose && repoRootAt(resolve(start))) {
    throw new Error(`${resolve(start)} is inside the unslop-godot repository itself, not a Godot project: a ${command} here would report on the tool's own fixtures and examples. Try the demo: ${invocation()} ${command} examples/slop-arena`);
  }
  const below = project.loose && project.nestedProjects?.length ? projectsBelow(project, command) : null;
  const entries = project.looseLimit.toLocaleString('en');
  if (project.loose && !project.scripts.size && !project.scenes.size) {
    if (below) throw new Error(`no project.godot at or above ${resolve(start)}, but ${below.count} below it: ${below.list}. Run it on one: ${below.next}`);
    if (project.truncated) throw new Error(`no project.godot at or above ${resolve(start)}, and no Godot files in the first ${entries} entries below it. Name a project folder.`);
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
    ctx: {
      command: invocation(),
      cmd: (words) => nextCommand(args, words),
      targetLabel: project.facts.target.label,
      targetNote: targetNote(project),
      scopeNote: [
        below ? `Left out: ${below.list}, each a Godot project of its own. To scan one: ${below.next}` : null,
        project.loose && project.truncated ? `It stopped after ${entries} entries, so files may be missing. Name a smaller folder.` : null,
      ].filter(Boolean).join('\n') || null,
    },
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
 * `--files` as the project knows it, or an Error for the first name that is no file of the project.
 * A scan limited to a name that matches nothing would run on no file and read as a clean project.
 */
export function checkedFiles(project, list) {
  const files = projectFiles(project.root, list);
  if (!files.length) return files;
  const known = project.allFiles.map((abs) => relative(project.root, abs).split(sep).join('/'));
  const have = new Set(known);
  for (const f of files) {
    if (have.has(f)) continue;
    if (known.some((k) => k.startsWith(`${f.replace(/\/$/, '')}/`))) throw new Error(`--files ${f}: that is a folder. Name the files in it.`);
    const [close] = nearest(f, known, { limit: 1 }).filter((k) => editDistance(f.toLowerCase(), k.toLowerCase()) <= 2); // a path is not a word: two letters off at most
    throw new Error(`--files ${f}: no such file in this project.${close ? ` Did you mean ${close}?` : ''}`);
  }
  return files;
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
