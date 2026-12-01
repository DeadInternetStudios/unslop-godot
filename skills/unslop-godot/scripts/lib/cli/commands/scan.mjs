import { scanProject } from '../../engine/scan.mjs';
import { documentJson } from '../../schema.mjs';
import { recordScan } from '../../state.mjs';
import { parseArgs } from '../args.mjs';
import { renderChanges } from '../changes.mjs';
import { openFromArgs, packageVersion, projectFiles } from '../context.mjs';
import { formatText, pluralize, useColor } from '../format.mjs';
import { previewEntries } from './fix.mjs';
import { io } from '../io.mjs';

export async function scan(argv, { preview = false } = {}) {
  const args = parseArgs(argv, { flags: ['json', 'verbose', 'short', 'preview', 'no_color', 'color'], multi: ['only', 'skip', 'files'] });
  const { project, ctx, scope } = openFromArgs(args, { loose: true });
  const files = args.opts.files?.length ? projectFiles(project.root, args.opts.files) : scope;
  const result = scanProject(project, { only: args.opts.only, skip: args.opts.skip, files });
  recordScan(project, result, { full: !args.opts.only && !args.opts.skip && !files });
  const colorize = useColor(process.stdout, args.opts);
  if (args.opts.json) {
    const doc = documentJson({ tool: packageVersion(), project, scan: result, verification: 'statically-verified', extra: { internal_errors: result.internalErrors.map((e) => ({ rule: e.rule, file: e.file, message: e.message })), unused_suppressions: result.unusedSuppressions } });
    io.out(`${JSON.stringify(doc, null, 2)}\n`);
  } else {
    io.out(`${formatText(result, ctx, { colorize, verbose: !!args.opts.verbose, short: !!args.opts.short })}\n`);
    if ((preview || args.opts.preview) && !args.opts.short) {
      const entries = previewEntries(project, result.findings);
      const n = entries.reduce((sum, e) => sum + e.labels.length, 0);
      if (n) {
        io.out(`\nThe ${pluralize(n, 'safe fix', 'safe fixes')} would change this (nothing is written):\n\n${renderChanges(entries, { colorize })}\n`);
      }
    }
  }
  for (const e of result.internalErrors.slice(0, 5)) io.err(`internal error in ${e.rule}${e.file ? ` on ${e.file}` : ''}: ${e.message}\n`);
  return result.findings.some((f) => f.severity === 'error') ? 1 : 0;
}
