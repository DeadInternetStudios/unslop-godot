// `check`: let the real Godot load the project and say what it printed. It runs on a copy in a
// temp folder, so the project is never opened by the engine.

import { checkProject, engineSilent, summarize } from '../../engine/check.mjs';
import { findGodotBinaries, namedSkipSentences } from '../../engine/oracle.mjs';
import { scanProject } from '../../engine/scan.mjs';
import { documentJson, verificationLevel } from '../../schema.mjs';
import { recordCheck, recordScan } from '../../state.mjs';
import { resolveVersions } from '../../version.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { checkedFiles, noStateYet, openFromArgs, packageVersion, stateNote } from '../context.mjs';
import { pluralize, useColor, wrapText } from '../format.mjs';
import { io } from '../io.mjs';

function paint(enabled) {
  const wrap = (code) => (s) => (enabled ? `\u001b[${code}m${s}\u001b[0m` : s);
  return { red: wrap(31), yellow: wrap(33), dim: wrap(2), bold: wrap(1), green: wrap(32), cyan: wrap(36) };
}

const where = (f) => (f.line ? `${f.file}:${f.line}` : f.file);

function renderText(check, scan, c, { limit = 12 } = {}) {
  const out = [];
  const bin = `Godot ${check.binary.version}`;
  const what = [pluralize(check.files.scripts, 'script'), pluralize(check.files.scenes, 'scene')].filter((x) => !x.startsWith('0 ')).join(' and ');
  if (check.ran && check.checked) {
    out.push(`${bin} loaded ${check.complete ? '' : 'some of '}the ${what || 'files'} from a copy of the project. Your files were not touched.`);
  } else if (check.ran) {
    out.push(`${bin} started, but loaded no files.`);
  }
  for (const note of check.notes) out.push(c.dim(wrapText(note, 100)));
  out.push('');

  const errors = check.findings.filter((f) => f.level === 'error');
  const warnings = check.findings.filter((f) => f.level === 'warning');
  const list = (title, items, tint) => {
    if (!items.length) return;
    out.push(c.bold(`${title} (${items.length})`));
    for (const f of items.slice(0, limit)) {
      const tag = f.explainedBy.length ? c.dim(` [${f.explainedBy.join(', ')}: the scan reports it too]`) : f.rule ? c.dim(` [${f.rule}]`) : '';
      out.push(`  ${tint(where(f).padEnd(24))} ${f.message}${tag}`);
    }
    if (items.length > limit) out.push(c.dim(`  …and ${items.length - limit} more (--json lists all)`));
    out.push('');
  };
  list('Engine errors', errors, c.red);
  list('Engine warnings', warnings, c.yellow);

  const silent = engineSilent(check, scan);
  if (silent.length) {
    const stopped = new Set(check.unloaded);
    const cut = silent.filter((f) => stopped.has(f.file));
    const unseen = silent.filter((f) => !stopped.has(f.file));
    const block = (list, title, why) => {
      if (!list.length) return;
      out.push(c.bold(`${title} ${pluralize(list.length, 'error')}`));
      out.push(c.dim(wrapText(why, 100, '  ')));
      for (const f of list.slice(0, 5)) out.push(`  ${c.dim(where(f).padEnd(24))} ${f.id}  ${f.message}`);
      if (list.length > 5) out.push(c.dim(`  …and ${list.length - 5} more`));
      out.push('');
    };
    block(cut, 'The scan found', 'The engine stops at the first error in a script it cannot load, so it never reached these. Fix the first error, then run check again.');
    block(unseen, 'The scan found', 'The engine did not mention these. That is expected for a member that does not exist on a typed object, a wrong API for this version, or a bad path: the engine finds them only when the line runs.');
  }
  if (check.suppressed.length) {
    out.push(c.dim(`Set aside: ${pluralize(check.suppressed.length, 'engine message')}. ${check.suppressed[0].reason}${check.suppressed.length > 1 ? ' (and similar)' : ''}.`));
  }

  const s = summarize(check);
  const verdict = !check.ran ? 'nothing to check' : !check.complete ? 'did not finish' : s.errors ? `${pluralize(s.errors, 'error')}${s.onlyEngine ? `, ${s.onlyEngine} only the engine saw` : ''}` : 'no errors';
  out.push(`${c.bold('unslop-godot check')} ${c.dim('·')} ${bin}${check.strict ? ' (strict)' : ''} ${c.dim('·')} ${verdict}${s.warnings ? ` ${c.dim('·')} ${pluralize(s.warnings, 'warning')}` : ''} ${c.dim(`· ${check.ms} ms`)}`);
  return out.join('\n');
}

export async function check(argv, { findBinaries = findGodotBinaries, ask, out = io.out } = {}) {
  const args = parseArgs(argv, SPECS.check);
  const { project, ctx } = openFromArgs(args);
  const files = args.opts.files?.length ? checkedFiles(project, args.opts.files) : null;
  const say = (text) => out(`${text}\n`);
  const fail = (text) => io.err(`${text}\n`);
  const named = args.opts.binary ?? project.userConfig?.godotPath;
  const skipped = [];
  const found = resolveVersions({ project, binaries: findBinaries({ explicit: named, search: !named, onSkip: (path, why) => skipped.push({ path, why }) }) });

  if (found.project.godot3) {
    fail(`This is a Godot 3 project. unslop-godot checks Godot 4 projects with a Godot 4 engine, so there is nothing to run. ${ctx.cmd('scan')} still works on it.`);
    return 2;
  }
  if (!found.chosen) {
    const namedSentences = namedSkipSentences(skipped);
    fail(`No Godot binary was found, so the engine cannot check anything.${namedSentences.length ? ` ${namedSentences.join(' ')}` : ''} Set GODOT_BIN to the Godot executable, or pass --binary <path>. ${ctx.cmd('version')} shows what was looked for. ${ctx.cmd('scan')} needs no binary.`);
    return 2;
  }

  const timeoutMs = args.opts.timeout ? Math.max(5, Number(args.opts.timeout)) * 1000 : 120_000;
  if (!Number.isFinite(timeoutMs)) {
    fail(`--timeout takes a number of seconds, not "${args.opts.timeout}".`);
    return 2;
  }
  const scan = scanProject(project);
  const first = noStateYet(project);
  const kept = recordScan(project, scan);
  const result = await checkProject(project, {
    ask,
    binary: found.chosen,
    relation: found.relation,
    scan,
    strict: args.opts.strict ?? project.userConfig?.strict ?? false,
    deep: !!args.opts.deep,
    files,
    timeoutMs,
  });
  if (!files) recordCheck(project, result, { scan });
  const s = summarize(result);

  if (args.opts.json) {
    const doc = documentJson({
      tool: packageVersion(),
      project,
      scan,
      check: result,
      binary: { ...found.chosen, relation: found.relation },
      verification: verificationLevel({ ...result, errors: s.errors }),
      timingMs: result.ms,
      extra: {
        engine: {
          ran: result.ran,
          complete: result.complete,
          strict: result.strict,
          deep: result.deep,
          files: result.files,
          checked: result.checked,
          errors: s.errors,
          warnings: s.warnings,
          only_engine: s.onlyEngine,
          unloaded: result.unloaded,
          notes: result.notes,
          timed_out: result.timedOut,
          crashed: result.crashed,
          refused: result.refused,
        },
      },
    });
    say(JSON.stringify(doc, null, 2));
  } else {
    say(renderText(result, scan, paint(useColor(process.stdout, args.opts))));
  }
  if (kept && first && !args.opts.json) io.err(stateNote(ctx));
  if (result.crashed || result.timedOut || result.refused || (result.ran && !result.complete)) return 2;
  return s.errors ? 1 : 0;
}
