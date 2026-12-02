// `report`: the summary to hand to the person who asked for the work. It scans the project as it
// is now, compares it with the first scan of the session, and says what was fixed, what still
// needs a decision and how it was checked. Writing it ends the session.

import { scanProject } from '../../engine/scan.mjs';
import { allRules } from '../../rules/registry.mjs';
import { buildReport, renderMarkdown, reportJson } from '../../report.mjs';
import { currentSession, endSession, readState } from '../../state.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { openFromArgs, packageVersion } from '../context.mjs';
import { io } from '../io.mjs';

export async function report(argv) {
  const args = parseArgs(argv, SPECS.report);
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
  const markdown = renderMarkdown(doc, { limit, cmd: ctx.cmd });
  if (args.opts.json) {
    io.out(`${JSON.stringify(reportJson(doc, { project, scan, markdown, timingMs: Date.now() - started }), null, 2)}\n`);
  } else {
    io.out(markdown);
  }
  if (!args.opts.keep) {
    endSession(project.root);
    // The report text is for pasting, so what this run did to the session goes to standard error.
    if (session && !args.opts.json) io.err(`That report closed the session: the next scan starts a new one, with a new first scan to compare against. \`${ctx.cmd('report --keep')}\` leaves it open.\n`);
  }
  return 0;
}
