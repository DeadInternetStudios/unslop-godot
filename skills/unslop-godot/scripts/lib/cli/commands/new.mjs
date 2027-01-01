import { constants, copyFileSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../args.mjs';
import { invocation, typedPath } from '../context.mjs';
import { pluralize } from '../format.mjs';
import { io } from '../io.mjs';
import { SPECS } from '../specs.mjs';

const STARTER = fileURLToPath(new URL('../../../../assets/raincut/', import.meta.url));
const EXCLUDED = new Set([
  '.godot', '.import', '.mono', '.git', '.unslop', '.agents', '.claude', '.cursor', '.codex', '.100x',
  'node_modules', '.ds_store', 'thumbs.db',
]);

const statAt = (path) => lstatSync(path, { bigint: true, throwIfNoEntry: false });

function isWithin(root, path) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`);
}

function starterEntries(source) {
  const entries = [];
  function walk(dir, prefix = '') {
    for (const name of readdirSync(dir).sort()) {
      if (EXCLUDED.has(name.toLowerCase())) continue;
      const rel = join(prefix, name);
      const path = join(dir, name);
      const stat = statAt(path);
      if (stat?.isDirectory()) {
        entries.push({ rel, directory: true });
        walk(path, rel);
      } else if (stat?.isFile()) {
        entries.push({ rel, directory: false });
      } else {
        throw new Error(`The Raincut template contains an unsupported entry at ${rel}. Every entry must be a regular file or folder.`);
      }
    }
  }
  walk(source);
  for (const required of ['project.godot', 'LICENSE']) {
    if (!entries.some(({ rel, directory }) => rel === required && !directory)) {
      throw new Error(`The bundled Raincut template is missing ${required}. Use a complete unslop-godot installation.`);
    }
  }
  return entries;
}

function emptyFolder(path, stat) {
  if (stat?.isSymbolicLink()) throw new Error(`${path} is a symbolic link. Choose an empty or new folder.`);
  if (stat && !stat.isDirectory()) throw new Error(`${path} is not a folder. Choose an empty or new folder.`);
  if (stat && readdirSync(path).length) throw new Error(`${path} is not empty. Choose an empty or new folder.`);
}

function planDestination(named) {
  const requested = resolve(named);
  let base = dirname(requested);
  const missing = [];
  while (!statAt(base)) {
    const up = dirname(base);
    if (up === base) throw new Error(`No parent folder is available for ${requested}.`);
    missing.unshift(basename(base));
    base = up;
  }
  // Resolve the existing parent once, so a link in the parent path cannot redirect the copy.
  const path = realpathSync.native(base);
  const anchor = { path, stat: statAt(path) };
  if (!anchor.stat?.isDirectory()) throw new Error(`${base} is not a folder.`);
  const project = join(path, ...missing, basename(requested));
  const existing = statAt(project);
  emptyFolder(project, existing);
  return { project, anchor, missing, existing };
}

// Keep track of the objects we created, including their parent folders. A failed
// copy removes only those entries. Another process can add files or replace a path.
function stillHere(entry) {
  if (entry.parent && !stillHere(entry.parent)) return false;
  const stat = statAt(entry.path);
  if (!stat || stat.dev !== entry.stat.dev || stat.ino !== entry.stat.ino) return false;
  return entry.stat.isDirectory() || stat.ctimeNs === entry.stat.ctimeNs;
}

function requireCurrent(entry) {
  if (!stillHere(entry)) throw new Error(`${entry.path} changed during the copy.`);
}

function installStarter(source, entries, { project, anchor, missing, existing }, copyFile) {
  const created = [];
  function remember(path, parent, directory) {
    const stat = statAt(path);
    if (directory ? !stat?.isDirectory() : !stat?.isFile()) throw new Error(`${path} changed during the copy.`);
    const entry = { path, parent, stat };
    created.push(entry);
    return entry;
  }

  function makeFolder(path, parent) {
    requireCurrent(parent);
    mkdirSync(path);
    return remember(path, parent, true);
  }

  try {
    let parent = anchor;
    for (const name of missing) parent = makeFolder(join(parent.path, name), parent);
    let root;
    if (existing) {
      root = { path: project, stat: existing, parent };
      requireCurrent(root);
      emptyFolder(project, existing);
    } else {
      root = makeFolder(project, parent);
    }
    const folders = new Map([['.', root]]);
    for (const { rel, directory } of entries) {
      const parent = folders.get(dirname(rel));
      const target = join(project, rel);
      if (directory) {
        folders.set(rel, makeFolder(target, parent));
        continue;
      }
      const from = join(source, rel);
      if (!statAt(from)?.isFile() || !isWithin(source, realpathSync.native(from))) {
        throw new Error(`The Raincut template changed at ${rel}.`);
      }
      requireCurrent(parent);
      copyFile(from, target, constants.COPYFILE_EXCL);
      remember(target, parent, false);
    }
  } catch (error) {
    const left = [];
    for (const entry of created.reverse()) {
      try {
        if (!stillHere(entry)) continue;
        if (entry.stat.isDirectory()) rmdirSync(entry.path);
        else unlinkSync(entry.path);
      } catch {
        left.push(entry.path);
      }
    }
    const cleanup = left.length ? ` Could not remove ${left.join(', ')} during cleanup.` : '';
    throw new Error(`Could not copy Raincut to ${project}. ${error.message}${cleanup}`, { cause: error });
  }
}

export async function newGame(argv, { source = STARTER, out = io.out, copyFile = copyFileSync } = {}) {
  const args = parseArgs(argv, SPECS.new);
  const named = args._[0];
  if (!named) throw new Error(`new needs an empty or new folder. Try ${invocation()} new my-game.`);
  const dest = planDestination(named);
  source = resolve(source);
  if (!statAt(source)?.isDirectory()) {
    throw new Error('The bundled Raincut template folder is missing. Use a complete unslop-godot installation.');
  }
  source = realpathSync.native(source);
  if (isWithin(source, dest.project)) throw new Error('Choose a folder outside the bundled Raincut template.');
  const entries = starterEntries(source);
  const files = entries.filter((entry) => !entry.directory).map(({ rel }) => rel.split(sep).join('/')).sort();
  const dryRun = args.opts.dry_run !== undefined;
  if (!dryRun) installStarter(source, entries, dest, copyFile);

  const project = dest.project;
  const projectFile = join(project, 'project.godot');
  if (args.opts.json !== undefined) {
    out(`${JSON.stringify({ project, template: 'raincut', dry_run: dryRun, files, project_file: projectFile }, null, 2)}\n`);
  } else if (dryRun) {
    out(`Would copy Raincut to ${typedPath(project)} (${pluralize(files.length, 'file')}).\n`);
  } else {
    const plan = files.includes('shrine.plan') ? ` --plan ${typedPath(join(project, 'shrine.plan'))}` : '';
    out(`Created Raincut in ${typedPath(project)}.\nOpen ${typedPath(projectFile)} in Godot 4.8 or run \`${invocation()} playtest ${typedPath(project)}${plan}\`.\n`);
  }
  return 0;
}
