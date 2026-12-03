// `fix`: apply the changes the rules can make on their own, or show them with --dry-run.

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyFixes } from '../../fix/apply.mjs';
import { fixKind, planFixes } from '../../fix/plan.mjs';
import { scanProject } from '../../engine/scan.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { entriesFromPlan, entriesFromResult, renderChanges } from '../changes.mjs';
import { snakeKeys } from '../../schema.mjs';
import { recordFixes } from '../../state.mjs';
import { checkedFiles, openFromArgs, typedPath } from '../context.mjs';
import { pluralize, useColor } from '../format.mjs';
import { placesOf } from '../../unreadable.mjs';
import { checkRuleFilters } from '../rule-filter.mjs';
import { dict } from '../../util/dict.mjs';
import { io } from '../io.mjs';

const TIER_SETS = dict({ auto: ['auto'], review: ['auto', 'review'], all: ['auto', 'review'] });

/** The errors a fix made visible, as a sentence: the old code hid them, so the person was never told. */
function uncoveredLine(errors, dryRun) {
  const named = errors.slice(0, 3).map((f) => `${f.id} at ${f.file}:${f.line}`).join(', ');
  const more = errors.length > 3 ? ` and ${errors.length - 3} more` : '';
  return `${dryRun ? 'These fixes would uncover' : 'The fixes uncovered'} ${pluralize(errors.length, 'more error')} that the old code ${dryRun ? 'hides' : 'hid'}: ${named}${more}.`;
}

/**
 * What the run is about to do, as one sentence, or null: the safe fixes and the ones that change what the code does, counted
 * the way the scan counts them. A fix can make more visible (a renamed base class lets the rules read its methods), so the
 * number of review fixes is a floor, and the end of the run says when it found more.
 */
function tierLine(result, tiers, scope, ctx) {
  const count = (kind) => result.findingsBefore.filter((f) => fixKind(f) === kind && (!scope || scope.has(f.file))).length;
  const safe = count('auto');
  const review = count('review');
  if (!review) return null;
  const many = review !== 1;
  if (tiers.includes('review')) {
    return `Review tier: ${safe ? `${pluralize(safe, 'safe fix', 'safe fixes')} and ` : ''}at least ${review} that change${many ? '' : 's'} what the code does. Read each diff before you keep it.`;
  }
  const more = `At least ${review} ${safe ? 'more ' : ''}${many ? 'change' : 'changes'} what the code does, so ${many ? 'they wait' : 'it waits'} for --tier review. To preview ${many ? 'them' : 'it'}: ${ctx.cmd('fix --dry-run --tier review')}`;
  return safe ? `Safe fixes only (${safe}). ${more}` : `No safe fixes. ${more}`;
}

/** The fixes that the first scan did not list: an earlier fix made them visible, so the person is told they are there. */
function addedLine(result, scope, dryRun) {
  const was = new Map();
  for (const f of result.findingsBefore) {
    if (scope && !scope.has(f.file)) continue;
    const key = `${f.id}|${f.file}`;
    was.set(key, (was.get(key) ?? 0) + 1);
  }
  const added = result.applied.filter((a) => {
    const key = `${a.id}|${a.file}`;
    const left = was.get(key) ?? 0;
    if (left > 0) { was.set(key, left - 1); return false; }
    return true;
  });
  if (!added.length) return null;
  const named = added.slice(0, 3).map((a) => `${a.id} at ${a.file}:${a.line}`).join(', ');
  const more = added.length > 3 ? ` and ${added.length - 3} more` : '';
  return `${added.length === 1 ? '1 of these fixes was' : `${added.length} of these fixes were`} not in the scan: an earlier fix made ${added.length === 1 ? 'it' : 'them'} visible (${named}${more}).`;
}

const skipText = (s) => `${s.id ? `${s.id} at ` : ''}${s.file}${s.line ? `:${s.line}` : ''}: ${s.reason}`;

/** The same folder, whichever way each was written (a link, a trailing slash). */
const sameFolder = (a, b) => { try { return realpathSync(a) === realpathSync(b); } catch { return resolve(a) === resolve(b); } };

function undoLine(safety, ctx, files, root) {
  if (safety?.via === 'clean git tree') {
    // The names are relative to the project folder, so from any other folder the command has to say which one.
    const folder = sameFolder(process.cwd(), root) ? '' : `-C ${typedPath(root)} `;
    return `Undo: \`git ${folder}checkout -- ${files.map(typedPath).join(' ')}\` (the tree was clean before, and this touches only the files the fix changed).`;
  }
  if (safety?.via === 'backup') return `Undo: \`${ctx.cmd(`restore ${safety.backup}`)}\`.`;
  return 'No undo was prepared (--allow-dirty).';
}

export function tiersFrom(opts) {
  const asked = opts.tier ?? [];
  if (!asked.length) return TIER_SETS.auto;
  const out = new Set();
  for (const t of asked) {
    if (!TIER_SETS[t]) throw new Error(`unknown tier "${t}": use auto or review`);
    for (const x of TIER_SETS[t]) out.add(x);
  }
  return [...out];
}

/** The auto fixes a scan would apply, as diff entries (used by `scan --preview`). */
export function previewEntries(project, findings) {
  return entriesFromPlan(planFixes(findings, project, { tiers: ['auto'] }));
}

/** What `fix --json` prints. docs/json.md describes it. */
export function fixJson(result) {
  return snakeKeys({
    dryRun: result.dryRun,
    refused: result.refused,
    passes: result.passes,
    applied: result.applied,
    reverted: result.reverted,
    skipped: result.skipped,
    uncovered: result.uncovered.map((f) => ({ id: f.id, file: f.file, line: f.line, severity: f.severity })),
    files: result.files.map((f) => f.rel),
    remaining: result.findingsAfter.length,
    unreadable: result.unreadableAfter.length,
  });
}

export async function fix(argv) {
  const args = parseArgs(argv, SPECS.fix);
  checkRuleFilters(args);
  const { project, ctx, scope: named } = openFromArgs(args, { loose: true, command: 'fix' });
  const colorize = useColor(process.stdout, args.opts);
  const tiers = tiersFrom(args.opts);
  const listed = args.opts.files?.length ? checkedFiles(project, args.opts.files) : named;
  const scope = listed ? new Set(listed) : null;
  const result = applyFixes(project.root, {
    tiers,
    only: [...(args.opts.only ?? []), ...(args.opts.rules ?? [])],
    skip: args.opts.skip,
    godot: args.opts.godot,
    open: project.openOptions,
    scope,
    dryRun: !!args.opts.dry_run,
    allowDirty: !!args.opts.allow_dirty,
    backupFirst: !!args.opts.backup,
  });
  recordFixes(project, result);
  const out = (text) => io.out(`${text}\n`);

  if (args.opts.json) {
    out(JSON.stringify(fixJson(result), null, 2));
    return result.refused ? 2 : 0;
  }

  const tierNote = tierLine(result, tiers, scope, ctx);
  if (!result.files.length && !result.reverted.length && !result.refused) {
    out(`No ${tiers.includes('review') ? '' : 'safe '}fixes to make against Godot ${ctx.targetLabel}.`);
    for (const s of result.skipped.slice(0, 5)) out(`  skipped ${skipText(s)}`);
    if (tierNote) out(tierNote);
    return 0;
  }
  if (result.refused && !result.dryRun) {
    io.err(`Nothing was written. ${result.refused.message}\n`);
    for (const f of result.refused.dirtyFiles.slice(0, 5)) io.err(`  uncommitted: ${f}\n`);
    io.err(`To see the change first: ${ctx.cmd('fix --dry-run')}\n`);
    return 2;
  }
  if (tierNote) out(tierNote);
  if (result.files.length) out(renderChanges(entriesFromResult(result), { colorize }));

  const n = result.applied.length;
  if (!result.files.length) {
    // Every file with fixes was put back: nothing changed, so there is nothing to count and nothing to undo.
    out(result.dryRun ? 'Dry run: nothing would change. Nothing was written.' : 'Nothing was changed.');
  } else if (result.dryRun) {
    out(`Dry run: ${pluralize(n, 'fix', 'fixes')} in ${pluralize(result.files.length, 'file')} would change. Nothing was written.`);
  } else {
    out(`Fixed ${pluralize(n, 'finding')} in ${pluralize(result.files.length, 'file')}.`);
    out(undoLine(result.safety, ctx, result.files.map((f) => f.rel), project.root));
  }
  const added = addedLine(result, scope, result.dryRun);
  if (added) out(added);
  const hidden = result.uncovered.filter((f) => f.severity === 'error');
  if (hidden.length) out(uncoveredLine(hidden, result.dryRun));
  for (const r of result.reverted) out(result.dryRun ? `Would put back ${r.file}: ${r.reason}. None of its fixes are counted above.` : `Put back ${r.file}: ${r.reason}.`);
  if (result.reverted.length) {
    const files = [...new Set(result.reverted.map((r) => r.file))];
    out(`${files.length === 1 ? 'That file keeps' : 'Those files keep'} all of ${files.length === 1 ? 'its' : 'their'} findings: ${ctx.cmd(`scan --files ${typedPath(files.join(','))}`)} lists ${files.length === 1 ? 'them' : 'them'}, and the fix line under each says how to make the change by hand.`);
  }
  for (const s of result.skipped.slice(0, 8)) out(`Skipped ${skipText(s)}.`);
  const left = result.findingsAfter.filter((f) => f.severity === 'error').length;
  const torn = result.unreadableAfter;
  if (!result.dryRun) {
    if (left) out(`${pluralize(left, 'error')} still to fix. Run ${ctx.cmd('scan')} to see them.`);
    // A script that did not read in full has checks that never ran, so "no errors" is about the rest of the project.
    else if (torn.length) out(`No errors left in what the scan could read. ${pluralize(torn.length, 'script')} did not read cleanly: ${placesOf(torn)}. ${torn.length === 1 ? 'It may' : 'They may'} hold more. ${ctx.cmd('check')} has a real Godot load the project, which finds more.`);
    else out(`No errors left in the scan. ${ctx.cmd('check')} has a real Godot load the project, which finds more.`);
  }
  return 0;
}
