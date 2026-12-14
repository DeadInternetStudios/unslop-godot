// How findings read on a terminal.
//
// The shape is an inspection sheet: where the defect is, what is wrong in plain words,
// the line of code, the exact fix, and (once per rule) what the player or the editor
// would see. Errors and warnings are shown in full. Advisories are one line each, after
// them, because they are things to know and not things that break.
//
// A sheet longer than a screen opens with what is in it: how many findings, what each fix label
// means and how many of each there are, and the command to run next. A short sheet has no head.

import { fixKind } from '../fix/plan.mjs';
import { placesOf, unexplained } from '../unreadable.mjs';

/** A sheet of more lines than this opens with a head. A screen holds about this many. */
const LONG_SHEET = 30;

function color(enabled) {
  const wrap = (code) => (s) => (enabled ? `\u001b[${code}m${s}\u001b[0m` : s);
  return { red: wrap(31), yellow: wrap(33), cyan: wrap(36), dim: wrap(2), bold: wrap(1), green: wrap(32) };
}

export function useColor(stream, opts = {}) {
  if (opts.no_color || process.env.NO_COLOR) return false;
  if (opts.color) return true;
  return !!stream.isTTY;
}

/** How wide to set the text: the terminal's width (60 to 120), or null when output goes to a pipe or a file. */
export function terminalWidth(stream) {
  return stream.isTTY && stream.columns ? Math.max(60, Math.min(stream.columns, 120)) : null;
}

/**
 * A word wider than a row, cut in two: the part that fits `room`, and the rest. The cut falls after a member dot, a bracket,
 * a slash or a comma when one is far enough along, so a call chain breaks where a reader would, and at the edge of the row
 * when none is. The rest is never shorter than four characters, so no row holds just `)` and a quote.
 * Every character is kept: the two parts put together are the word.
 */
function cutWord(word, room) {
  if (word.length <= room) return [word, ''];
  const limit = Math.min(room, word.length - 4);
  let cut = limit;
  for (let i = limit - 1; i >= room / 3; i--) {
    if (('.' === word[i] && /[A-Za-z_]/.test(word[i + 1])) || '(/,'.includes(word[i])) {
      cut = i + 1;
      break;
    }
  }
  return [word.slice(0, cut), word.slice(cut)];
}

/**
 * The words of `text` as rows: the first at most `first` characters, the others at most `rest`.
 * With `cut`, a single word wider than the row it would start (a call chain, a path) is broken over rows too, so that no
 * row runs past the width. Without it the word stays whole, which a command someone will copy needs.
 */
function rowsOf(text, first, rest = first, { cut = false } = {}) {
  const rows = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    let left = word;
    while (left) {
      const room = rows.length ? rest : first;
      if (line && line.length + 1 + left.length <= room) {
        line = `${line} ${left}`;
        break;
      }
      if (!cut || left.length <= (line ? rest : room)) {
        // It fits the row it starts, or it may not be cut: as it always was.
        if (line) rows.push(line);
        line = left;
        break;
      }
      if (line && line.length + 1 < room / 2) {
        // Half the row is still free: the word starts there and goes on over the rows that follow.
        const [part, more] = cutWord(left, room - line.length - 1);
        rows.push(`${line} ${part}`);
        line = '';
        left = more;
      } else {
        if (line) rows.push(line);
        line = '';
        const [part, more] = cutWord(left, rows.length ? rest : first);
        if (more) rows.push(part);
        else line = part;
        left = more;
      }
    }
  }
  if (line) rows.push(line);
  return rows.length ? rows : [''];
}

/** Break text into lines of at most `width` characters at spaces; `indent` starts every line. */
export function wrapText(text, width = 92, indent = '') {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (line && indent.length + line.length + 1 + word.length > width) {
      out.push(indent + line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) out.push(indent + line);
  return out.join('\n');
}

export function pluralize(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

// The mark after a message for the two levels that ask a reader to look first. `high` has none, and a `judgment` finding is an advisory.
export const CONFIDENCE_WORD = { medium: 'likely', context: 'context' };
const LABEL = 'fix [manual]'.length; // the widest label of the lines under a finding
const MIN_ROOM = 20; // the least a row of text may hold, however long what comes before it on the row is

/** How many findings each kind of fix covers (see `fixKind`: what `fix` does with it), for the head and the "next" lines. Each finding is in one. */
export function fixCounts(findings) {
  const out = { auto: 0, review: 0, manual: 0, none: 0 };
  for (const f of findings) out[fixKind(f) ?? 'none']++;
  return out;
}

export function summaryParts(findings) {
  const counts = { error: 0, warning: 0, advisory: 0 };
  for (const f of findings) counts[f.severity]++;
  const parts = [];
  if (counts.error) parts.push(pluralize(counts.error, 'error'));
  if (counts.warning) parts.push(pluralize(counts.warning, 'warning'));
  if (counts.advisory) parts.push(pluralize(counts.advisory, 'advisory', 'advisories'));
  return { counts, text: findings.length ? `${pluralize(findings.length, 'finding')} (${parts.join(', ')})` : 'no findings' };
}

/** `text` cut into rows of at most `room` characters, at a space when there is one, with every other character kept (a line of code is not reflowed). */
function cutRows(text, room) {
  const rows = [];
  let rest = String(text);
  while (rest.length > room) {
    let at = rest.lastIndexOf(' ', room);
    if (at < room / 2) at = room;
    rows.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^ /, '');
  }
  rows.push(rest);
  return rows;
}

/** `16 scripts, 21 scenes and 1 shader`. */
function inventory(stats) {
  const parts = [pluralize(stats.files, 'script'), stats.scenes ? pluralize(stats.scenes, 'scene') : null, stats.shaders ? pluralize(stats.shaders, 'shader') : null].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
}

/**
 * @param result      what scanProject returned
 * @param ctx         { targetLabel, targetNote, command, cmd } where `command` is how to call the tool again and `cmd(words)` writes the next command for what was scanned
 * @param options     { colorize, verbose, short, width, preview } where `preview` says that the diff of the safe fixes follows the sheet
 */
export function formatText(result, ctx, { colorize = false, verbose = false, short = false, width = null, preview = false } = {}) {
  const c = color(colorize);
  const lines = [];
  // With a `width` (a terminal), a long text goes on wrapped rows that line up under its first word.
  // Without one (a pipe, a file, CI) every text stays on one line, so grep and diff see whole sentences.
  const flow = (styledHead, headLength, text, { hang = headLength, paint = (x) => x } = {}) => {
    if (!width) {
      lines.push(`${styledHead}${paint(text)}`);
      return;
    }
    const rows = rowsOf(text, Math.max(MIN_ROOM, width - headLength), Math.max(MIN_ROOM, width - hang), { cut: true });
    rows.forEach((row, i) => lines.push(`${i === 0 ? styledHead : ' '.repeat(hang)}${paint(row)}`));
  };
  // A sentence of the heading or the footer: wrapped like the rest, and the command in it kept whole above the floor
  // width and broken at its spaces below it, so no row runs past the width a narrow terminal asked for. The command
  // is painted in color where it fits whole, and as a breakable word where it does not.
  const sentence = (text, { command = null, paint = (x) => x } = {}) => {
    const whole = command && width && command.length <= width;
    const held = whole ? text.replace(command, () => command.replace(/ /g, '\u0001')) : text;
    const rows = width ? rowsOf(held, width) : [held];
    for (const row of rows) {
      const plain = row.replace(/\u0001/g, ' ');
      lines.push(whole && plain.includes(command) ? plain.split(command).map(paint).join(c.cyan(command)) : paint(plain));
    }
  };
  if (short) {
    for (const f of result.findings) lines.push(`${f.file}:${f.line}:${f.col}: ${f.severity} ${f.id} ${f.message}`);
    return lines.join('\n');
  }
  const run = (words) => ctx.cmd?.(words) ?? `${ctx.command ?? 'unslop-godot'} ${words}`;

  sentence(`Checking against Godot ${ctx.targetLabel}${ctx.targetNote ? ` ${ctx.targetNote}` : ''}.`, { paint: c.dim });
  for (const note of (ctx.scopeNote ?? '').split('\n').filter(Boolean)) sentence(note, { paint: c.dim });
  lines.push('');
  const sheetStarts = lines.length;

  const loud = result.findings.filter((f) => f.severity !== 'advisory');
  const quiet = result.findings.filter((f) => f.severity === 'advisory');
  const explained = new Set();
  const pad = ' '.repeat(8);

  const byFile = new Map();
  for (const f of loud) {
    if (!byFile.has(f.file)) byFile.set(f.file, []);
    byFile.get(f.file).push(f);
  }
  for (const [file, list] of byFile) {
    lines.push(c.bold(file));
    for (const f of list) {
      const sev = f.severity === 'error' ? c.red('error  ') : c.yellow('warning');
      const where = `${f.line}:${f.col}`.padEnd(7);
      const word = CONFIDENCE_WORD[f.confidence];
      const head = `  ${where} ${f.severity === 'error' ? 'error  ' : 'warning'} ${f.id}  `;
      if (width) {
        flow(`  ${c.dim(where)} ${sev} ${c.bold(f.id)}  `, head.length, `${f.message}${word ? ` (${word})` : ''}`, { paint: (row) => (word && row.endsWith(`(${word})`) ? `${row.slice(0, -`(${word})`.length)}${c.dim(`(${word})`)}` : row) });
      } else {
        lines.push(`  ${c.dim(where)} ${sev} ${c.bold(f.id)}  ${f.message}${word ? c.dim(` (${word})`) : ''}`);
      }
      // The code line keeps its own spacing. On a narrow terminal it goes on more rows under its first character.
      if (f.evidence) {
        const rows = width ? cutRows(f.evidence, Math.max(30, width - pad.length - 3)) : [f.evidence];
        rows.forEach((row) => lines.push(`  ${pad} ${c.dim(row)}`));
      }
      // Wrapped, the fix and the reason start where the message does (column 24), so the eye runs down one edge.
      if (f.fix?.note) {
        const kind = fixKind(f);
        const label = `fix [${kind}]`;
        flow(`  ${pad} ${c.green('fix')} ${c.dim(`[${kind}]`)}${' '.repeat(width ? LABEL - label.length + 1 : 1)}`, 2 + pad.length + 1 + (width ? LABEL + 1 : label.length + 1), f.fix.note);
      }
      if (f.why && (verbose || !explained.has(f.id))) {
        flow(`  ${pad} ${c.dim('why:')}${' '.repeat(width ? LABEL - 'why:'.length + 1 : 1)}`, 2 + pad.length + 1 + (width ? LABEL + 1 : 'why:'.length + 1), f.why, { paint: c.dim });
        explained.add(f.id);
      }
    }
    lines.push('');
  }

  if (quiet.length) {
    lines.push(c.bold(`Advisories (${quiet.length})`));
    for (const f of quiet) flow(`  ${c.dim(`${f.file}:${f.line}`)}  ${c.cyan(f.id)}  `, `  ${f.file}:${f.line}  ${f.id}  `.length, f.message, { hang: 6 });
    lines.push('');
  }

  const fixes = fixCounts(result.findings);
  // These sentences point at the fix line under a finding. An advisory is one line under "Advisories", with no fix line, so it is not counted.
  const withLine = fixCounts(loud);
  const stuck = unexplained(result);
  const long = lines.length - sheetStarts > LONG_SHEET;

  // A sheet longer than a screen says what is in it first: how many, what each label means, and what to type next.
  // The rows add up to the count in the first line: each finding is in one of them.
  if (long) {
    const marked = Object.keys(CONFIDENCE_WORD).map((level) => [CONFIDENCE_WORD[level], loud.filter((f) => f.confidence === level).length]).filter(([, n]) => n);
    const rows = [
      [withLine.auto, c.green('fix') + c.dim(' [auto]'), 'fix [auto]', '`fix` makes these on its own, and each is safe'],
      [withLine.review, c.green('fix') + c.dim(' [review]'), 'fix [review]', '`fix --tier review` makes these. They change what the code does: read each diff'],
      [withLine.manual, c.green('fix') + c.dim(' [manual]'), 'fix [manual]', 'no patch: you make the change, and the fix line says how'],
      [withLine.none, c.dim('no fix'), 'no fix', 'the message says what is wrong'],
      [quiet.length, c.cyan('advisories'), 'advisories', 'notes with no fix, listed last'],
    ].filter(([n]) => n > 0);
    const numberWidth = String(Math.max(...rows.map(([n]) => n))).length;
    const labelWidth = Math.max(...rows.map(([, , plain]) => plain.length));
    const before = lines.length;
    sentence(`${summaryParts(result.findings).text} in ${inventory(result.stats)}.`, { paint: c.bold });
    for (const [n, styled, plain, meaning] of rows) {
      const head = `  ${String(n).padStart(numberWidth)}  ${plain.padEnd(labelWidth)}  `;
      flow(`  ${String(n).padStart(numberWidth)}  ${styled}${' '.repeat(labelWidth - plain.length)}  `, head.length, meaning);
    }
    // These are inside the rows above, not rows of their own.
    if (marked.length) sentence(`Of these, ${marked.map(([word, n]) => `${n} ${n === 1 ? 'is' : 'are'} (${word})`).join(' and ')}: a lead to read, not a verdict.`, { paint: c.dim });
    if (summaryParts(result.findings).counts.error && (summaryParts(result.findings).counts.warning || quiet.length)) {
      sentence('Start with the errors: they break the game, and some stop a script from loading at all. Warnings and advisories can wait.');
    }
    if (fixes.auto) {
      const them = fixes.auto === 1 ? 'it' : 'them';
      if (preview) sentence(`The safe fixes are shown as a diff after the sheet. To make ${them} and keep a copy of every file first: ${run('fix --backup')}`, { command: run('fix --backup') });
      else sentence(`To see the safe fixes as a diff before ${fixes.auto === 1 ? 'it is' : 'they are'} made: ${run('fix --dry-run')}`, { command: run('fix --dry-run') });
    }
    lines.splice(sheetStarts, 0, ...lines.splice(before), '');
  }

  const stats = result.stats;
  // Findings about the project itself (no main scene, a torn project.godot), not about a script, say so in the
  // count line for a small sheet: a lone error there must not read as "this script is broken".
  const missingScene = result.findings.filter((f) => f.id === 'P003');
  const countText = !result.findings.length && stuck.length ? 'no findings in what it could read'
    : missingScene.length && result.findings.every((f) => f.id === 'P003') ? `${summaryParts(result.findings).text} (the main scene)`
    : summaryParts(result.findings).text;
  const pieces = [
    [c.bold('unslop-godot'), 'unslop-godot'],
    [pluralize(stats.files, 'script'), pluralize(stats.files, 'script')],
    ...(stats.scenes ? [[pluralize(stats.scenes, 'scene'), pluralize(stats.scenes, 'scene')]] : []),
    ...(stats.shaders ? [[pluralize(stats.shaders, 'shader'), pluralize(stats.shaders, 'shader')]] : []),
    [countText, countText],
    [c.dim(`${stats.ms} ms`), `${stats.ms} ms`],
  ];
  // The counts line is one line, unless a narrow terminal needs it on more: it breaks between its parts.
  const dot = c.dim('·');
  let row = [];
  let rowLength = 0;
  for (const [styled, plain] of pieces) {
    if (width && row.length && rowLength + 3 + plain.length > width) {
      lines.push(row.join(` ${dot} `));
      row = [];
      rowLength = 0;
    }
    rowLength += (row.length ? 3 : 0) + plain.length;
    row.push(styled);
  }
  lines.push(row.join(` ${dot} `));

  const { hidden, minConfidence, config, excluded } = stats;
  if (stuck.length) {
    const n = stuck.length;
    sentence(`${pluralize(n, 'script')} did not read cleanly: ${placesOf(stuck)}. Some checks could not run on the part the scan could not read, so treat the findings for ${n === 1 ? 'it' : 'them'} as a minimum. ${run('check')} has Godot load the project and say what is wrong.`, { command: run('check'), paint: c.dim });
  }
  const foreign = [[stats.csharp, 'C# file'], [stats.gdextension, 'GDExtension file']].filter(([n]) => n > 0).map(([n, word]) => pluralize(n, word));
  if (foreign.length) {
    const only = foreign.length === 1 && /^1 /.test(foreign[0]);
    sentence(`${foreign.join(' and ')} ${only ? 'is' : 'are'} in this project. The scan reads GDScript, scenes and shaders, not C# or native code, so a clean scan covers less.`, { paint: c.dim });
  }
  const linked = stats.symlinks ?? [];
  if (linked.length) {
    const one = linked.length === 1;
    const names = `${linked.slice(0, 3).join(', ')}${linked.length > 3 ? ` and ${linked.length - 3} more` : ''}`;
    sentence(`${one ? 'A symbolic link' : `${linked.length} symbolic links`} in this project (${names}) ${one ? 'leads' : 'lead'} outside it. The scan does not follow links, so what ${one ? 'it leads' : 'they lead'} to was not read, and a clean scan covers less. Copy the code into the project to scan it.`, { paint: c.dim });
  }
  if (hidden) sentence(`${pluralize(hidden, 'finding')} below "${minConfidence}" confidence ${hidden === 1 ? 'is' : 'are'} hidden. --min-confidence judgment shows every one.`, { paint: c.dim });
  if (config && (config.ignore.length || config.paths_exclude.length)) {
    const parts = [config.ignore.length ? `ignoring ${config.ignore.join(', ')}` : null, config.paths_exclude.length ? `leaving out ${config.paths_exclude.join(', ')}${excluded ? ` (${pluralize(excluded, 'file')})` : ''}` : null].filter(Boolean);
    sentence(`.unslop.toml: ${parts.join('; ')}. --all sets this aside.`, { paint: c.dim });
  }
  if (fixes.auto) {
    const one = fixes.auto === 1;
    const own = `${pluralize(fixes.auto, 'fix', 'fixes')} [auto] ${one ? 'is' : 'are'} safe to apply on ${one ? 'its' : 'their'} own.`;
    if (preview) sentence(`${own} The diff below shows ${one ? 'it' : 'them'}.`);
    else sentence(`${own} ${run('fix --dry-run')} previews the change.`, { command: run('fix --dry-run') });
  }
  if (withLine.review) {
    const one = withLine.review === 1;
    const preview = run('fix --dry-run --tier review');
    sentence(`${withLine.review}${fixes.auto ? ' more' : ''} [review] ${one ? 'is' : 'are'} made by fix --tier review, and ${one ? 'changes' : 'change'} what the code does. ${preview} shows ${one ? 'it' : 'them'} first.`, { command: preview });
  }
  if (withLine.manual) sentence(`${withLine.manual} [manual] ${withLine.manual === 1 ? 'has' : 'have'} no patch: the fix line says how to make the change yourself.`);
  if (!long) {
    const words = Object.keys(CONFIDENCE_WORD).filter((level) => loud.some((f) => f.confidence === level)).map((level) => `(${CONFIDENCE_WORD[level]})`);
    if (words.length) sentence(`${words.join(' and ')} after a message ${words.length === 1 ? 'marks' : 'mark'} a lead to read, not a verdict.`, { paint: c.dim });
    if (quiet.length && !loud.length) sentence(`The ${pluralize(quiet.length, 'advisory', 'advisories')} above ${quiet.length === 1 ? 'has' : 'have'} no fix: ${quiet.length === 1 ? 'it is' : 'they are'} notes to read, nothing to apply.`, { paint: c.dim });
  }
  return lines.join('\n');
}
