// `fix`: show, and later apply, the changes the rules can make on their own.

import { diffFromEdits, formatUnified } from '../../fix/diff.mjs';
import { planFixes } from '../../fix/plan.mjs';
import { scanProject } from '../../engine/scan.mjs';
import { parseArgs } from '../args.mjs';
import { openFromArgs } from '../context.mjs';
import { pluralize, useColor } from '../format.mjs';

const TIER_SETS = { auto: ['auto'], review: ['auto', 'review'], all: ['auto', 'review'] };

export function tiersFrom(opts) {
  const asked = opts.tier ?? [];
  if (!asked.length) return TIER_SETS.auto;
  const out = new Set();
  for (const t of asked) for (const x of TIER_SETS[t] ?? []) out.add(x);
  return [...out];
}

/** The diff for every planned file, then one line that says nothing was written. */
export function renderPlan(plan, { colorize = false, context = 2 } = {}) {
  const dim = (s) => (colorize ? `\u001b[2m${s}\u001b[0m` : s);
  const out = [];
  for (const file of plan.files) {
    out.push(dim(`${file.rel}: ${file.applied.map((f) => `${f.id} line ${f.line}`).join(', ')}`));
    out.push(formatUnified(file.rel, diffFromEdits(file.before, file.edits, { context }), { colorize }));
    out.push('');
  }
  return out.join('\n');
}

export function fixCount(plan) {
  return plan.files.reduce((n, f) => n + f.applied.length, 0);
}

export async function fix(argv) {
  const args = parseArgs(argv, { flags: ['dry_run', 'no_color', 'color'], multi: ['only', 'skip', 'tier'] });
  const { project, ctx } = openFromArgs(args);
  const colorize = useColor(process.stdout, args.opts);
  const tiers = tiersFrom(args.opts);
  const result = scanProject(project, { only: args.opts.only, skip: args.opts.skip });
  const plan = planFixes(result.findings, project, { tiers });
  const n = fixCount(plan);

  if (!n) {
    process.stdout.write(`${ctx.command.startsWith('node') ? 'unslop-godot' : ctx.command}: no ${tiers.includes('review') ? '' : 'safe '}fixes to make against Godot ${ctx.targetLabel}.\n`);
    for (const s of plan.skipped.slice(0, 5)) process.stdout.write(`  skipped ${s.finding.id} at ${s.finding.file}:${s.finding.line}: ${s.reason}\n`);
    return 0;
  }
  process.stdout.write(`${renderPlan(plan, { colorize })}\n`);
  for (const s of plan.skipped) process.stdout.write(`skipped ${s.finding.id} at ${s.finding.file}:${s.finding.line}: ${s.reason}\n`);
  process.stdout.write(`${pluralize(n, 'fix', 'fixes')} in ${pluralize(plan.files.length, 'file')}.\n`);
  if (!args.opts.dry_run) {
    process.stderr.write('Nothing was written: applying fixes arrives with its safety checks. Use --dry-run for now.\n');
    return 2;
  }
  process.stdout.write('Dry run: nothing was written.\n');
  return 0;
}
