import { createBackup, listBackups, restoreBackup } from '../../fix/backup.mjs';
import { findProjectRoot } from '../../project/project.mjs';
import { parseArgs } from '../args.mjs';
import { invocation } from '../context.mjs';
import { pluralize } from '../format.mjs';
import { io } from '../io.mjs';

function root(args) {
  const found = findProjectRoot(args._[args._.length - 1] ?? process.cwd());
  if (!found) throw new Error('no project.godot found here or above');
  return found;
}

export async function backup(argv) {
  const args = parseArgs(argv, { flags: [], known: ['project'] });
  const dir = root(args);
  const made = createBackup(dir);
  io.out(`Saved ${pluralize(made.count, 'file')} to .unslop/backups/${made.stamp}/\nPut them back with: ${invocation()} restore ${made.stamp}\n`);
  return 0;
}

export async function restore(argv) {
  const args = parseArgs(argv, { flags: ['list'], known: ['project'] });
  const positional = args._.filter((a) => /^\d{4}-/.test(a));
  const dir = root({ _: args._.filter((a) => !/^\d{4}-/.test(a)) });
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
