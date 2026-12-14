import { scanProject } from '../../engine/scan.mjs';
import { changedFiles } from '../../fix/git.mjs';
import { documentJson } from '../../schema.mjs';
import { recordScan } from '../../state.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { renderChanges } from '../changes.mjs';
import { checkedFiles, noStateYet, openFromArgs, packageVersion, stateNote } from '../context.mjs';
import { formatText, pluralize, terminalWidth, useColor } from '../format.mjs';
import { checkRuleFilters } from '../rule-filter.mjs';
import { previewEntries } from './fix.mjs';
import { io } from '../io.mjs';
import { unexplained } from '../../unreadable.mjs';

const CONFIDENCE = ['high', 'medium', 'context', 'judgment'];
const FAIL_ON = ['error', 'warning', 'advisory', 'never'];
const SEVERITY_RANK = { error: 0, warning: 1, advisory: 2 };

/** The value of a choice option, or an Error that lists the choices. */
function choice(args, key, allowed, fallback) {
  const value = args.opts[key] ?? fallback;
  if (value === undefined || value === null) return null;
  if (!allowed.includes(value)) throw new Error(`--${key.replace(/_/g, '-')} takes ${allowed.slice(0, -1).join(', ')} or ${allowed.at(-1)}, not "${value === true ? '' : value}".`);
  return value;
}

/** `--width`: the columns to wrap long text at. Without it, the terminal's width, and none in a pipe. */
function widthFrom(args) {
  const raw = args.opts.width;
  if (raw === undefined) return terminalWidth(process.stdout);
  const columns = Number(raw);
  if (!Number.isInteger(columns) || columns < 0 || (columns > 0 && columns < 60) || columns > 400) {
    throw new Error(`--width takes a number of columns from 60 to 400, or 0 for no wrapping, not "${raw === true ? '' : raw}".`);
  }
  return columns || null;
}

/** The files `--changed` names: what git says differs from the last commit, as the scanner knows them. */
function changedScope(project, args, scope) {
  if (project.loose) throw new Error('--changed needs a Godot project (a folder with project.godot) that is in a git repository.');
  if (args.opts.files?.length || scope) throw new Error('--changed picks the files itself. Leave out --files and the file path, or leave out --changed.');
  const changed = changedFiles(project.root);
  if (changed === null) throw new Error('--changed needs the project to be in a git repository, and git to be installed.');
  const known = new Set([...project.scripts.values(), ...project.scenes.values(), ...project.shaders.values()].map((f) => f.rel));
  return changed.filter((rel) => known.has(rel));
}

export async function scan(argv, { preview = false } = {}) {
  const args = parseArgs(argv, SPECS.scan);
  checkRuleFilters(args);
  const { project, ctx, scope } = openFromArgs(args, { loose: true });
  const minConfidence = choice(args, 'min_confidence', CONFIDENCE);
  const failOn = choice(args, 'fail_on', FAIL_ON, project.userConfig?.failOn ?? 'error');
  const width = widthFrom(args);
  const changed = args.opts.changed ? changedScope(project, args, scope) : null;
  const files = changed ?? (args.opts.files?.length ? checkedFiles(project, args.opts.files) : scope);
  const only = [...(args.opts.only ?? []), ...(args.opts.rules ?? [])];
  const result = scanProject(project, { only, skip: args.opts.skip, files, minConfidence, all: !!args.opts.all });
  const first = noStateYet(project);
  const kept = recordScan(project, result, { full: !only.length && !args.opts.skip && !files && !minConfidence });
  const colorize = useColor(process.stdout, args.opts);
  if (args.opts.json) {
    const doc = documentJson({ tool: packageVersion(), project, scan: result, verification: 'statically-verified', extra: { internal_errors: result.internalErrors.map((e) => ({ rule: e.rule, file: e.file, message: e.message })), unused_suppressions: result.unusedSuppressions } });
    io.out(`${JSON.stringify(doc, null, 2)}\n`);
  } else {
    const note = changed ? `Scanning the ${pluralize(changed.length, 'file')} that git says changed${changed.length ? '' : ': nothing differs from the last commit'}.` : null;
    const showDiff = (preview || args.opts.preview) && !args.opts.short;
    io.out(`${formatText(result, { ...ctx, scopeNote: [ctx.scopeNote, note].filter(Boolean).join('\n') || null }, { colorize, verbose: !!args.opts.verbose, short: !!args.opts.short, width, preview: showDiff })}\n`);
    if (showDiff) {
      const entries = previewEntries(project, result.findings);
      const n = entries.reduce((sum, e) => sum + e.labels.length, 0);
      if (n) {
        io.out(`\nThe ${pluralize(n, 'safe fix', 'safe fixes')} would change this (nothing is written):\n\n${renderChanges(entries, { colorize })}\n`);
        io.out(`\nTo make ${n === 1 ? 'this change' : `these ${n} changes`} and keep a copy of every file first: ${ctx.cmd('fix --backup')}\n`);
      }
    }
  }
  for (const e of result.internalErrors.slice(0, 5)) io.err(`internal error in ${e.rule}${e.file ? ` on ${e.file}` : ''}: ${e.message}\n`);
  if (kept && first && !args.opts.json) io.err(stateNote(ctx));
  // A script the parser could not read in full has findings Godot would report that the scan never saw,
  // so it fails the check whatever --fail-on asks for: the exit code has to agree with the sheet's own
  // "treat findings as a minimum" warning. (--json reads the same from counts.unreadable.)
  if (unexplained(result).length) return 1;
  return failOn !== 'never' && result.findings.some((f) => SEVERITY_RANK[f.severity] <= SEVERITY_RANK[failOn]) ? 1 : 0;
}
