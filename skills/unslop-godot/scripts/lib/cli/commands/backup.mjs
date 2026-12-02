import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createBackup, listBackups, restoreBackup } from '../../fix/backup.mjs';
import { findProjectRoot } from '../../project/project.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { invocation, typedPath } from '../context.mjs';
import { pluralize } from '../format.mjs';
import { io } from '../io.mjs';

/** The path the command was given, else --project, else null (the folder it was started in). */
const namedPath = (paths, project) => paths.at(-1) ?? (typeof project === 'string' ? project : null);

/** The project a path is in, or the one the command was started in. */
function root(named) {
  if (named && !existsSync(resolve(named))) throw new Error(`${named} is not a file or folder.`);
  const found = findProjectRoot(named ?? process.cwd());
  if (!found) throw new Error(`no project.godot at or above ${resolve(named ?? process.cwd())}`);
  return found;
}

export async function backup(argv) {
  const args = parseArgs(argv, SPECS.backup);
  const named = namedPath(args._, args.opts.project);
  const made = createBackup(root(named));
  const where = named ? ` ${typedPath(named)}` : '';
  io.out(`Saved ${pluralize(made.count, 'file')} to .unslop/backups/${made.stamp}/\nPut them back with: ${invocation()} restore ${made.stamp}${where}\n`);
  return 0;
}

export async function restore(argv) {
  const args = parseArgs(argv, SPECS.restore);
  const positional = args._.filter((a) => /^\d{4}-/.test(a));
  const named = namedPath(args._.filter((a) => !/^\d{4}-/.test(a)), args.opts.project);
  const dir = root(named);
  const where = named ? ` ${typedPath(named)}` : '';
  const stamps = listBackups(dir);
  const makeOne = `${invocation()} backup${where} makes one.`;
  if (args.opts.list) {
    io.out(stamps.length ? stamps.map((s) => `${s}\n`).join('') : `No backups in this project yet. ${makeOne}\n`);
    return 0;
  }
  const wanted = positional[0];
  if (!stamps.length) throw new Error(`there is no backup to restore${wanted ? `, so none called ${wanted}` : ''}. ${makeOne}`);
  if (wanted && !stamps.includes(wanted)) throw new Error(`there is no backup called ${wanted}. ${invocation()} restore --list${where} lists them.`);
  const result = restoreBackup(dir, wanted);
  io.out(result.restored.length
    ? `Restored ${pluralize(result.restored.length, 'file')} from ${result.stamp}:\n${result.restored.map((r) => `  ${r}`).join('\n')}\n`
    : `Nothing to restore: every file already matches ${result.stamp}.\n`);
  return 0;
}
