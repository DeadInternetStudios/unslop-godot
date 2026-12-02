// How findings read on a terminal.
//
// The shape is an inspection sheet: where the defect is, what is wrong in plain words,
// the line of code, the exact fix, and (once per rule) what the player or the editor
// would see. Errors and warnings are shown in full. Advisories are one line each, after
// them, because they are things to know and not things that break.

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

/** The words of `text` as rows: the first at most `first` characters, the others at most `rest`. */
function rowsOf(text, first, rest = first) {
  const rows = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const room = rows.length ? rest : first;
    if (line && line.length + 1 + word.length > room) {
      rows.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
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

const CONFIDENCE_WORD = { medium: 'likely', low: 'unsure' };
const LABEL = 'fix [manual]'.length; // the widest label of the lines under a finding

/** How many findings each fix tier covers, for the "next" lines. */
export function fixCounts(findings) {
  const out = { auto: 0, review: 0, manual: 0, none: 0 };
  for (const f of findings) {
    if (!f.fix) out.none++;
    else if (f.fix.tier === 'auto' && f.fix.edits?.length) out.auto++;
    else if (f.fix.tier === 'manual') out.manual++;
    else out.review++;
  }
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

/**
 * @param result      what scanProject returned
 * @param ctx         { targetLabel, targetNote, command, cmd } where `command` is how to call the tool again and `cmd(words)` writes the next command for what was scanned
 * @param options     { colorize, verbose, short }
 */
export function formatText(result, ctx, { colorize = false, verbose = false, short = false, width = null } = {}) {
  const c = color(colorize);
  const lines = [];
  // With a `width` (a terminal), a long text goes on wrapped rows that line up under its first word.
  // Without one (a pipe, a file, CI) every text stays on one line, so grep and diff see whole sentences.
  const flow = (styledHead, headLength, text, { hang = headLength, paint = (x) => x } = {}) => {
    if (!width) {
      lines.push(`${styledHead}${paint(text)}`);
      return;
    }
    const rows = rowsOf(text, Math.max(30, width - headLength), Math.max(30, width - hang));
    rows.forEach((row, i) => lines.push(`${i === 0 ? styledHead : ' '.repeat(hang)}${paint(row)}`));
  };
  // A sentence of the heading or the footer: wrapped like the rest, and the command in it kept whole and in color.
  const sentence = (text, { command = null, paint = (x) => x } = {}) => {
    const held = command ? text.replace(command, () => command.replace(/ /g, '\u0001')) : text;
    const rows = width ? rowsOf(held, width) : [held];
    for (const row of rows) {
      const plain = row.replace(/\u0001/g, ' ');
      lines.push(command && plain.includes(command) ? plain.split(command).map(paint).join(c.cyan(command)) : paint(plain));
    }
  };
  if (short) {
    for (const f of result.findings) lines.push(`${f.file}:${f.line}:${f.col}: ${f.severity} ${f.id} ${f.message}`);
    return lines.join('\n');
  }

  sentence(`Checking against Godot ${ctx.targetLabel}${ctx.targetNote ? ` ${ctx.targetNote}` : ''}.`, { paint: c.dim });
  for (const note of (ctx.scopeNote ?? '').split('\n').filter(Boolean)) sentence(note, { paint: c.dim });
  lines.push('');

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
      if (f.evidence) lines.push(`  ${pad} ${c.dim(f.evidence)}`);
      // Wrapped, the fix and the reason start where the message does (column 24), so the eye runs down one edge.
      if (f.fix?.note) {
        const label = `fix [${f.fix.tier}]`;
        flow(`  ${pad} ${c.green('fix')} ${c.dim(`[${f.fix.tier}]`)}${' '.repeat(width ? LABEL - label.length + 1 : 1)}`, 2 + pad.length + 1 + (width ? LABEL + 1 : label.length + 1), f.fix.note);
      }
      if (f.why && (verbose || !explained.has(f.id))) {
        flow(`  ${pad} ${c.dim('why:')}${' '.repeat(width ? LABEL - 'why:'.length + 1 : 1)}`, 2 + pad.length + 1 + (width ? LABEL + 1 : 'why:'.length + 1), f.why, { paint: c.dim });
        explained.add(f.id);
      }
    }
    lines.push('');
  }

  if (quiet.length) {
    lines.push(c.bold(`Worth knowing (${quiet.length})`));
    for (const f of quiet) flow(`  ${c.dim(`${f.file}:${f.line}`)}  ${c.cyan(f.id)}  `, `  ${f.file}:${f.line}  ${f.id}  `.length, f.message, { hang: 6 });
    lines.push('');
  }

  const { text } = summaryParts(result.findings);
  const scenes = result.stats.scenes ? ` ${c.dim('·')} ${pluralize(result.stats.scenes, 'scene')}` : '';
  const shaders = result.stats.shaders ? ` ${c.dim('·')} ${pluralize(result.stats.shaders, 'shader')}` : '';
  lines.push(`${c.bold('unslop-godot')} ${c.dim('·')} ${pluralize(result.stats.files, 'script')}${scenes}${shaders} ${c.dim('·')} ${text} ${c.dim(`· ${result.stats.ms} ms`)}`);

  const run = (words) => ctx.cmd?.(words) ?? `${ctx.command ?? 'unslop-godot'} ${words}`;
  const { hidden, minConfidence, config, excluded, unreadable = [] } = result.stats;
  if (unreadable.length) {
    const named = unreadable.slice(0, 3).map((u) => `${u.file}:${u.line} (${u.message})`).join(', ');
    sentence(`${pluralize(unreadable.length, 'script')} did not read cleanly: ${named}${unreadable.length > 3 ? ` and ${unreadable.length - 3} more` : ''}. The scan cannot see the lines it could not read, so it may have missed findings there. ${run('check')} has Godot load the project and say what is wrong.`, { command: run('check'), paint: c.dim });
  }
  const foreign = [[result.stats.csharp, 'C# file'], [result.stats.gdextension, 'GDExtension file']].filter(([n]) => n > 0).map(([n, word]) => pluralize(n, word));
  if (foreign.length) {
    const only = foreign.length === 1 && /^1 /.test(foreign[0]);
    sentence(`${foreign.join(' and ')} ${only ? 'is' : 'are'} in this project. The scan reads GDScript, scenes and shaders, not C# or native code, so a clean scan covers less.`, { paint: c.dim });
  }
  if (hidden) sentence(`${pluralize(hidden, 'finding')} below "${minConfidence}" confidence ${hidden === 1 ? 'is' : 'are'} hidden. --min-confidence judgment shows every one.`, { paint: c.dim });
  if (config && (config.ignore.length || config.paths_exclude.length)) {
    const parts = [config.ignore.length ? `ignoring ${config.ignore.join(', ')}` : null, config.paths_exclude.length ? `leaving out ${config.paths_exclude.join(', ')}${excluded ? ` (${pluralize(excluded, 'file')})` : ''}` : null].filter(Boolean);
    sentence(`.unslop.toml: ${parts.join('; ')}. --all sets this aside.`, { paint: c.dim });
  }
  const fixes = fixCounts(result.findings);
  if (fixes.auto) {
    const one = fixes.auto === 1;
    sentence(`${pluralize(fixes.auto, 'fix', 'fixes')} ${one ? 'is' : 'are'} safe to apply on ${one ? 'its' : 'their'} own. ${run('fix --dry-run')} previews the change.`, { command: run('fix --dry-run') });
  }
  // These two sentences point at the fix line under a finding. An advisory is one line under "Worth knowing", with no fix line, so it is not counted.
  const withLine = fixCounts(loud);
  if (withLine.review) sentence(`${withLine.review}${fixes.auto ? ' more' : ''} need${withLine.review === 1 ? 's' : ''} a look first. The fix line under each says what to change.`);
  if (withLine.manual) sentence(`${withLine.manual} need${withLine.manual === 1 ? 's' : ''} you to decide. The fix line has the steps.`);
  return lines.join('\n');
}
