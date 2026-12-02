// `init`: set a Godot project up so an agent uses this tool without being asked. See init/init.mjs.

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { repoRoot } from '../../fix/git.mjs';
import { initProject } from '../../init/init.mjs';
import { findProjectRoot } from '../../project/project.mjs';
import { parseArgs } from '../args.mjs';
import { invocation } from '../context.mjs';
import { io } from '../io.mjs';

// git reports real paths; a project reached through a link (the temp folder on a Mac) would otherwise
// be named two ways, and the files would be listed with paths like ../../../private/var/....
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

export function init(argv) {
  const args = parseArgs(argv, { flags: ['copy', 'update', 'claude', 'cursor', 'codex', 'mcp', 'dry_run', 'json'], known: ['copy', 'update', 'claude', 'cursor', 'codex', 'mcp', 'dry_run', 'json', 'workspace', 'project'] });
  const start = args._[0] ?? args.opts.project ?? process.cwd();
  const found = findProjectRoot(start);
  if (!found) {
    io.err(`unslop-godot init: no project.godot at or above ${resolve(start)}. Run it inside a Godot project, or name the folder.\n`);
    return 2;
  }
  const root = real(found);
  const workspace = typeof args.opts.workspace === 'string' ? real(resolve(args.opts.workspace)) : (repoRoot(root) ?? root);
  const actions = initProject({ root }, {
    workspace,
    claude: args.opts.claude ? true : undefined,
    cursor: args.opts.cursor ? true : undefined,
    codex: args.opts.codex ? true : undefined,
    mcp: !!args.opts.mcp,
    copy: !!args.opts.copy,
    update: !!args.opts.update,
    dryRun: !!args.opts.dry_run,
    script: process.argv[1] && /unslop\.mjs$/.test(process.argv[1]) ? resolve(process.argv[1]) : undefined,
  });
  if (args.opts.json) {
    io.out(`${JSON.stringify({ project: root, workspace, dry_run: !!args.opts.dry_run, actions }, null, 2)}\n`);
    return actions.some((a) => a.action === 'skipped') ? 1 : 0;
  }
  const width = Math.max(...actions.map((a) => a.action.length));
  const lines = [`unslop-godot init: ${root}${workspace === root ? '' : ` (agent files go in ${workspace})`}`, ''];
  for (const a of actions) lines.push(`${a.action.padEnd(width)}  ${a.path}${a.note ? `  ${a.note}` : ''}`);
  const wired = actions.some((a) => /settings\.json$|hooks\.json$|\.mdc$|AGENTS\.md$|mcp\.json$|config\.toml$/.test(a.path));
  if (!wired) lines.push('', `No .claude, .cursor or .codex folder here, and no AGENTS.md, so no agent was set up. Run ${invocation()} init --claude, --cursor or --codex for the agent you use.`);
  if (args.opts.dry_run) lines.push('', 'Nothing was written (--dry-run).');
  io.out(`${lines.join('\n')}\n`);
  return actions.some((a) => a.action === 'skipped') ? 1 : 0;
}
