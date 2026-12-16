#!/usr/bin/env node
// The GitHub Action's one step. It scans the project, prints the report the command line prints,
// puts an annotation on the line of each error and warning, writes the job summary and the outputs,
// and exits the way `unslop-godot scan --fail-on <level>` does.
//
// Inputs come from the environment (action.yml maps them):
//   INPUT_PATH            folder with project.godot, or a folder of scripts   (default: the workspace)
//   INPUT_FAIL_ON         error (default), warning, advisory or never
//   INPUT_GODOT           target Godot version, such as 4.3                   (default: from project.godot)
//   INPUT_MIN_CONFIDENCE  hide findings less sure than high, medium, context or judgment
//   INPUT_ONLY, INPUT_SKIP  rule ids, comma separated
//
// Locally: GITHUB_WORKSPACE="$PWD" INPUT_PATH=examples/slop-arena node action/run.mjs

import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { io } from '../skills/unslop-godot/scripts/lib/cli/io.mjs';
import { main } from '../skills/unslop-godot/scripts/lib/cli/main.mjs';

const FAIL_ON = ['error', 'warning', 'advisory', 'never'];
const ORDER = { error: 0, warning: 1, advisory: 2 };
const FAILS_ON = {
  error: 'The job fails on errors.',
  warning: 'The job fails on warnings and errors.',
  advisory: 'The job fails on any finding.',
  never: 'The job does not fail on findings. A script the scan could not read still fails it.',
};
/** GitHub shows at most this many annotations of one kind per step. */
export const ANNOTATION_CAP = 10;
export const SUMMARY_ROWS = 30;

/** Workflow commands end at a line break; `%`, `\r` and `\n` have to be escaped in the message, and `:` and `,` in a property. */
const escapeData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

async function capture(argv) {
  const saved = { out: io.out, err: io.err, state: process.env.UNSLOP_NO_STATE };
  const out = [];
  const err = [];
  io.out = (chunk) => { out.push(String(chunk)); return true; };
  io.err = (chunk) => { err.push(String(chunk)); return true; };
  process.env.UNSLOP_NO_STATE = '1'; // the session file is for `report`, and a checkout has no use for it
  try {
    const code = await main(argv);
    return { code, out: out.join(''), err: err.join('') };
  } catch (e) {
    // the command line prints this much and exits 2 when a command throws
    err.push(`unslop-godot: ${e?.message ?? e}\n`);
    return { code: 2, out: out.join(''), err: err.join('') };
  } finally {
    io.out = saved.out;
    io.err = saved.err;
    if (saved.state === undefined) delete process.env.UNSLOP_NO_STATE;
    else process.env.UNSLOP_NO_STATE = saved.state;
  }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "39 errors, 21 warnings, 4 advisories", or "no findings". */
export function countLine(counts) {
  const parts = [];
  if (counts.error) parts.push(plural(counts.error, 'error'));
  if (counts.warning) parts.push(plural(counts.warning, 'warning'));
  if (counts.advisory) parts.push(plural(counts.advisory, 'advisory', 'advisories'));
  if (counts.unreadable) parts.push(plural(counts.unreadable, 'script unreadable', 'scripts unreadable'));
  return parts.length ? parts.join(', ') : 'no findings';
}

const cell = (text, max = 240) => {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return (flat.length > max ? `${flat.slice(0, max - 1)}…` : flat).replace(/\|/g, '\\|');
};

/** The job summary: the counts, what was checked, and the first rows of findings, worst first. */
export function summaryMarkdown(doc, { failOn = 'error', rows = SUMMARY_ROWS } = {}) {
  const counts = { error: 0, warning: 0, advisory: 0, ...doc.counts };
  const lines = [`## unslop-godot: ${countLine(counts)}`, ''];
  const target = doc.target?.godot ? `Godot ${doc.target.godot}${doc.target.source === 'project.godot' ? ' (from project.godot)' : ''}` : 'the newest Godot';
  const checked = [plural(doc.stats?.files ?? 0, 'script'), plural(doc.stats?.scenes ?? 0, 'scene')].join(' and ');
  lines.push(`Checked ${checked} against ${target}. ${FAILS_ON[failOn] ?? FAILS_ON.error}`, '');
  const findings = [...doc.findings].sort((a, b) => (ORDER[a.severity] ?? 3) - (ORDER[b.severity] ?? 3) || a.path.localeCompare(b.path) || a.line - b.line);
  if (findings.length) {
    lines.push('| Severity | Rule | Where | What | Fix |', '| --- | --- | --- | --- | --- |');
    for (const f of findings.slice(0, rows)) {
      lines.push(`| ${f.severity} | ${f.rule} | \`${f.path}:${f.line}\` | ${cell(f.message)} | ${f.fix?.tier ?? ''} |`);
    }
    if (findings.length > rows) lines.push('', `${findings.length - rows} more are in the job log.`);
  } else {
    lines.push('Nothing to report.');
  }
  return `${lines.join('\n')}\n`;
}

/** One workflow command that puts a finding on its line, or null when the file is not inside the workspace. */
export function annotation(kind, finding, { project, workspace }) {
  const rel = relative(workspace, resolve(project, finding.path));
  const inside = rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
  const props = [];
  if (inside) props.push(`file=${escapeProperty(rel.split(sep).join('/'))}`, `line=${finding.line}`, `col=${finding.col}`);
  props.push(`title=${escapeProperty(`unslop-godot ${finding.rule}`)}`);
  return `::${kind} ${props.join(',')}::${escapeData(finding.message)}\n`;
}

const append = (file, text) => { if (file) appendFileSync(file, text); };

export async function run({ env = process.env, write = (s) => process.stdout.write(s) } = {}) {
  const workspace = resolve(env.GITHUB_WORKSPACE || process.cwd());
  const failOn = (env.INPUT_FAIL_ON || 'error').trim();
  if (!FAIL_ON.includes(failOn)) {
    write(`::error title=unslop-godot::fail-on is ${escapeData(JSON.stringify(failOn))}; it has to be one of ${FAIL_ON.join(', ')}\n`);
    return 2;
  }
  const project = resolve(workspace, env.INPUT_PATH || '.');
  const flags = [];
  for (const [name, flag] of [['INPUT_GODOT', '--godot'], ['INPUT_MIN_CONFIDENCE', '--min-confidence'], ['INPUT_ONLY', '--only'], ['INPUT_SKIP', '--skip']]) {
    const value = (env[name] ?? '').trim();
    if (value) flags.push(flag, value);
  }
  const scan = ['scan', project, ...flags];

  // What the scan printed is text from the project's own files. A line of it that looks like a
  // workflow command must stay text, so the runner is told to stop reading commands meanwhile.
  const human = await capture([...scan, '--no-color', '--fail-on', failOn]);
  const token = randomBytes(16).toString('hex');
  const printed = `${human.out}${human.err}`;
  write(`::stop-commands::${token}\n${printed}${printed.endsWith('\n') ? '' : '\n'}::${token}::\n`);

  const data = await capture([...scan, '--json', '--fail-on', 'never']);
  let doc = null;
  try { doc = JSON.parse(data.out); } catch { /* reported below */ }
  if (!doc || !Array.isArray(doc.findings)) {
    const reason = human.err.split('\n').find((l) => l.startsWith('unslop-godot: '))?.slice('unslop-godot: '.length); // what the command said it refused
    write(`::error title=unslop-godot::the scan of ${escapeData(env.INPUT_PATH || '.')} did not give a report (exit code ${human.code})${reason ? `: ${escapeData(reason)}` : '. Is there a project.godot or a .gd file there?'}\n`);
    append(env.GITHUB_OUTPUT, `exit-code=${human.code || 2}\n`);
    return human.code || 2;
  }

  for (const [severity, kind] of [['error', 'error'], ['warning', 'warning']]) {
    const found = doc.findings.filter((f) => f.severity === severity);
    for (const f of found.slice(0, ANNOTATION_CAP)) write(annotation(kind, f, { project: doc.project ?? project, workspace }));
    if (found.length > ANNOTATION_CAP) {
      write(`::notice title=unslop-godot::${plural(found.length - ANNOTATION_CAP, severity === 'error' ? 'more error' : 'more warning')} than GitHub shows as annotations; the job summary and the log list them all\n`);
    }
  }
  append(env.GITHUB_STEP_SUMMARY, `${summaryMarkdown(doc, { failOn })}\n`);
  const counts = { error: 0, warning: 0, advisory: 0, ...doc.counts };
  append(env.GITHUB_OUTPUT, [
    `errors=${counts.error}`, `warnings=${counts.warning}`, `advisories=${counts.advisory}`,
    `findings=${doc.findings.length}`, `exit-code=${human.code}`, '',
  ].join('\n'));
  return human.code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await run();
}
