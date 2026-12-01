// `report`: the summary to hand to the person who asked for the work. It scans the project as it
// is now, compares it with the first scan of the session, and says what was fixed, what still
// needs a decision and how it was checked. Writing it ends the session.

import { scanProject } from '../../engine/scan.mjs';
import { allRules } from '../../rules/registry.mjs';
import { buildReport, renderMarkdown, reportJson } from '../../report.mjs';
import { currentSession, endSession, readState } from '../../state.mjs';
import { parseArgs } from '../args.mjs';
import { openFromArgs, packageVersion } from '../context.mjs';
import { io } from '../io.mjs';

export async function report(argv) {
  const args = parseArgs(argv, { flags: ['json', 'keep'], known: ['json', 'keep', 'limit', 'godot', 'project', 'no_color', 'color'] });
  const { project, ctx } = openFromArgs(args);
  const limit = args.opts.limit ? Number(args.opts.limit) : undefined;
  if (limit !== undefined && !(limit >= 1)) {
    io.err('--limit takes a number of lines, 1 or more.\n');
    return 2;
  }
  const started = Date.now();
  const scan = scanProject(project);
  const session = currentSession(readState(project.root));
  const doc = buildReport({ project, scan, rules: allRules().length, session, tool: packageVersion() });
  const markdown = renderMarkdown(doc, { limit, command: ctx.command });
  if (args.opts.json) {
    io.out(`${JSON.stringify(reportJson(doc, { project, scan, markdown, timingMs: Date.now() - started }), null, 2)}\n`);
  } else {
    io.out(markdown);
  }
  if (!args.opts.keep) endSession(project.root);
  return 0;
}
