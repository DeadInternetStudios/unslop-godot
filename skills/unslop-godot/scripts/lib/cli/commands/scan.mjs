import { scanProject } from '../../engine/scan.mjs';
import { parseArgs } from '../args.mjs';
import { renderChanges } from '../changes.mjs';
import { openFromArgs } from '../context.mjs';
import { formatText, pluralize, useColor } from '../format.mjs';
import { previewEntries } from './fix.mjs';

export async function scan(argv, { preview = false } = {}) {
  const args = parseArgs(argv, { flags: ['json', 'verbose', 'short', 'preview', 'no_color', 'color'], multi: ['only', 'skip'] });
  const { project, ctx } = openFromArgs(args);
  const result = scanProject(project, { only: args.opts.only, skip: args.opts.skip });
  const colorize = useColor(process.stdout, args.opts);
  if (args.opts.json) {
    process.stdout.write(`${JSON.stringify({ target: ctx.targetLabel, project: project.root, ...result }, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatText(result, ctx, { colorize, verbose: !!args.opts.verbose, short: !!args.opts.short })}\n`);
    if ((preview || args.opts.preview) && !args.opts.short) {
      const entries = previewEntries(project, result.findings);
      const n = entries.reduce((sum, e) => sum + e.labels.length, 0);
      if (n) {
        process.stdout.write(`\nThe ${pluralize(n, 'safe fix', 'safe fixes')} would change this (nothing is written):\n\n${renderChanges(entries, { colorize })}\n`);
      }
    }
  }
  for (const e of result.internalErrors.slice(0, 5)) process.stderr.write(`internal error in ${e.rule}${e.file ? ` on ${e.file}` : ''}: ${e.message}\n`);
  return result.findings.some((f) => f.severity === 'error') ? 1 : 0;
}
