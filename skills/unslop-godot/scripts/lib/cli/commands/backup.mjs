import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createBackup, listBackups, restoreBackup } from '../../fix/backup.mjs';
import { findProjectRoot } from '../../project/project.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { invocation } from '../context.mjs';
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

/** A path as it is typed after a command: plain when it can be, in quotes when it has a space or another character the shell reads. */
const typed = (path) => (/^[\w@%+=:,./~-]+$/.test(path) ? path : `"${path.replace(/(["\\$`])/g, '\\$1')}"`);

export async function backup(argv) {
  const args = parseArgs(argv, SPECS.backup);
  const named = namedPath(args._, args.opts.project);
  const made = createBackup(root(named));
  const where = named ? ` ${typed(named)}` : '';
  io.out(`Saved ${pluralize(made.count, 'file')} to .unslop/backups/${made.stamp}/\nPut them back with: ${invocation()} restore ${made.stamp}${where}\n`);
  return 0;
}

export async function restore(argv) {
  const args = parseArgs(argv, SPECS.restore);
  const positional = args._.filter((a) => /^\d{4}-/.test(a));
  const dir = root(namedPath(args._.filter((a) => !/^\d{4}-/.test(a)), args.opts.project));
  if (args.opts.list) {
    for (const s of listBackups(dir)) io.out(`${s}\n`);
    return 0;
  }
  const result = restoreBackup(dir, positional[0]);
  io.out(result.restored.length
    ? `Restored ${pluralize(result.restored.length, 'file')} from ${result.stamp}:\n${result.restored.map((r) => `  ${r}`).join('\n')}\n`
    : `Nothing to restore: every file already matches ${result.stamp}.\n`);
  return 0;
}
