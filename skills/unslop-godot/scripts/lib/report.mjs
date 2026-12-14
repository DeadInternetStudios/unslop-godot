// The report: what was fixed, what the tool can still fix on its own, what needs a person, the
// advisories, and how it was checked. It is built from the scan as it is now, the first scan of
// the session (the "before", see state.mjs), what `fix` changed, and the checks that ran on the
// files as they are.
//
// Written so that a model that has never seen the project can hand it to its user as it is:
// fixes first, one sentence each, and always the line that says how much of this was verified.

import { CONFIDENCE_WORD } from './cli/format.mjs';
import { fixKind } from './fix/plan.mjs';
import { toRes } from './project/project.mjs';
import { compareWithBaseline, fingerprint } from './state.mjs';
import { documentJson, findingJson, verificationLevel } from './schema.mjs';
import { placesOf, unexplained } from './unreadable.mjs';

const LIMIT = 6;
const RANK = { error: 0, warning: 1, advisory: 2 };

/**
 * What each verification level means in the words of someone who has never heard of it. `ran` is whether an engine check
 * exists at all: "no Godot ran it" is true only when none did.
 */
const levelMeans = (level, ran) => (level === 'engine-verified'
  ? 'a real Godot loaded the files as they are now and printed no error'
  : ran
    ? 'the tool read the code; a Godot check ran, but it is not a clean load of the files as they are now'
    : 'the tool read the code; no Godot ran it');

const strip = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');

/** A report line is one sentence: the advice up to its first full stop (`scan` has the rest). */
const firstSentence = (text) => strip(String(text ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z`])/)[0]);

/**
 * `file:line: message → how to fix it [ID]`. A fixed item keeps the arrow only when the tool made
 * the change itself, because then the note says exactly what it did; for a change someone else
 * made, the note is only advice and would read as an instruction.
 */
export function lineOf(item, { fixed = false, severity = false } = {}) {
  const note = fixed && item.tier !== 'auto' ? '' : firstSentence(item.note);
  const word = CONFIDENCE_WORD[item.confidence];
  return `${severity && item.severity ? `${item.severity} ` : ''}${item.file}${item.line ? `:${item.line}` : ''}: ${strip(item.message)}${word ? ` (${word})` : ''}${note ? ` → ${note}` : ''}. [${item.id ?? item.rule ?? 'engine'}]`;
}

function fromFinding(f) {
  const kind = fixKind(f);
  return { id: f.id, file: f.file, line: f.line, message: f.message, note: f.fix?.note ?? null, severity: f.severity, confidence: f.confidence, tier: f.fix?.tier ?? null, kind, safe: kind === 'auto' };
}

/** The engine's last check, and whether it still describes the files as they are. */
export function checkStatus(session, project) {
  const c = session?.check;
  if (!c) return { ran: false };
  return { ran: true, fresh: c.fingerprint === fingerprint(project), ...c };
}

const RELATION_NOTE = {
  newer: (target) => ` (newer than the project's ${target}: whether an API exists is judged by the facts)`,
  older: (target) => ` (older than the project's ${target}: advisory only)`,
  same: () => '',
  unknown: () => '',
};

function engineClause(c, target) {
  if (!c.ran) return null;
  const what = [c.files?.scripts ? `${c.files.scripts} script${c.files.scripts === 1 ? '' : 's'}` : null, c.files?.scenes ? `${c.files.scenes} scene${c.files.scenes === 1 ? '' : 's'}` : null].filter(Boolean).join(' and ');
  const mode = [c.strict ? 'strict warnings' : null, c.deep ? 'scenes built' : null].filter(Boolean).join(', ');
  const head = `engine check with Godot ${c.binary}${(RELATION_NOTE[c.relation] ?? RELATION_NOTE.unknown)(target)}`;
  if (!c.fresh) return `${head}: out of date, the files changed after it ran. Run \`check\` again`;
  if (c.complete === false) return `${head}: did not finish (${c.checked} of ${(c.files?.scripts ?? 0) + (c.files?.scenes ?? 0)} files loaded)`;
  const result = c.errors ? `${c.errors} error${c.errors === 1 ? '' : 's'}${c.warnings ? `, ${c.warnings} warning${c.warnings === 1 ? '' : 's'}` : ''}` : `no errors${c.warnings ? `, ${c.warnings} warning${c.warnings === 1 ? '' : 's'}` : ''}`;
  return `${head}: ${what || 'no files'} loaded${mode ? ` (${mode})` : ''}, ${result}`;
}

/** What the scan could not read in full, as a clause of "how this was checked": a clean report over a broken script says so. */
function unreadableClause(scan) {
  const list = unexplained(scan);
  if (!list.length) return null;
  return `${list.length} script${list.length === 1 ? '' : 's'} did not read cleanly: ${placesOf(list)}, so the scan may have missed findings in ${list.length === 1 ? 'it' : 'them'}`;
}

function probeClause(p, project) {
  if (!p) return null;
  const fresh = p.fingerprint === fingerprint(project);
  return `frame-rate probe${p.summary ? ` ${p.summary}` : ''}: ${p.outcome}${fresh ? '' : ' (out of date: the files changed after it ran)'}`;
}

/**
 * @param parts { project, scan, rules, session, tool } where `session` is the one in progress
 *              (state.mjs `currentSession`) or null
 * @returns the report as data; `renderMarkdown` writes it as text
 */
export function buildReport({ project, scan, rules, session, tool = '0.0.0' }) {
  const live = session ?? null;
  const baseline = live?.baseline ?? null;
  const diff = baseline ? compareWithBaseline(baseline.findings, scan.findings) : null;

  const fixed = [];
  if (diff) fixed.push(...diff.fixed.map((b) => ({ id: b.id, file: b.file, line: b.line, message: b.message, note: b.note, tier: b.tier })));
  // What `fix` wrote counts even when the first scan was cut short or never happened.
  const untouchedSinceFix = (rel) => live?.fixedFiles?.[rel] !== undefined && project.fileAt(toRes(rel))?.hash === live.fixedFiles[rel];
  const seen = new Map();
  for (const f of fixed) seen.set(`${f.id}|${f.file}|${f.message}`, (seen.get(`${f.id}|${f.file}|${f.message}`) ?? 0) + 1);
  for (const f of live?.fixes ?? []) {
    const key = `${f.id}|${f.file}|${f.message}`;
    if (seen.get(key) > 0) { seen.set(key, seen.get(key) - 1); continue; }
    // The first scan saw the whole "before", so a fix that is not gone from it was undone (a restore,
    // an edit) ... unless the file is exactly what `fix` left. Then a fix of a later pass counts too:
    // a mistake that the first fix uncovered was never in the "before".
    if (diff && !baseline.omitted && !untouchedSinceFix(f.file)) continue;
    fixed.push({ id: f.id, file: f.file, line: f.line, message: f.message, note: f.note, tier: f.tier });
  }

  const introduced = new Set((diff?.introduced ?? []).map((b) => b.key));
  const now_ = scan.findings.map((f) => ({ finding: f, item: fromFinding(f) }));
  const open = now_.filter(({ finding }) => finding.severity !== 'advisory').map(({ item }) => item);
  // A fix the tool can make is not work for a person: it waits for `fix` (the safe ones) or for `fix --tier review` (the ones that
  // change what the code does), and the report says so apart from what needs a person's own hands.
  const safeFixes = open.filter((item) => item.kind === 'auto');
  const reviewFixes = open.filter((item) => item.kind === 'review');
  const needsYou = open.filter((item) => item.kind !== 'auto' && item.kind !== 'review');
  const advisories = now_.filter(({ finding }) => finding.severity === 'advisory').map(({ item }) => item);
  const newCount = baseline && !baseline.omitted ? now_.filter(({ finding }) => introduced.has(`${finding.id}|${finding.file}|${finding.evidence ?? ''}`)).length : null;

  const check = checkStatus(live, project);
  const engineErrors = check.ran && check.fresh ? (live.check.found ?? []).filter((f) => f.level === 'error' && !f.explainedBy?.length) : [];
  for (const e of engineErrors) needsYou.push({ id: e.rule ?? 'engine', file: e.file, line: e.line, message: e.message, note: null, severity: 'error', tier: null, engine: true });
  // Errors first, then warnings. The sort keeps the order of the scan (by file) inside each.
  for (const list of [safeFixes, reviewFixes, needsYou]) list.sort((a, b) => RANK[a.severity] - RANK[b.severity]);

  const level = verificationLevel(check.ran ? { ...check, errors: check.errors } : null, { fresh: !!check.fresh });
  const target = project.facts.target.label;
  const clauses = [
    `scan (Godot facts ${project.facts.versions[0].minor} to ${project.facts.versions[project.facts.versions.length - 1].id}, ${rules} rules)`,
    unreadableClause(scan),
    engineClause(check, target),
    probeClause(live?.probe, project),
  ].filter(Boolean);

  return {
    tool,
    project: project.config.name ?? null,
    target,
    startedAt: live?.startedAt ?? null,
    fixed,
    safeFixes,
    reviewFixes,
    needsYou,
    advisories,
    newSinceFirstScan: newCount,
    unreadable: unexplained(scan).length,
    verification: { level, clauses, means: levelMeans(level, check.ran) },
    first: baseline ? { at: baseline.at, findings: baseline.findings.length + (baseline.omitted ?? 0) } : null,
  };
}

/** The report as Markdown, the way a person reads it in a chat. */
export function renderMarkdown(doc, { limit = LIMIT, command = 'unslop-godot', cmd = (words) => `${command} ${words}` } = {}) {
  const out = [`## unslop-godot report: ${doc.project ?? 'project'} · target Godot ${doc.target}`, ''];
  const section = (title, items, opts, note = null) => {
    if (!items.length) return;
    out.push(`**${title} (${items.length})**`);
    if (note) out.push(note);
    for (const item of items.slice(0, limit)) out.push(`- ${lineOf(item, opts)}`);
    if (items.length > limit) out.push(`- …and ${items.length - limit} more (${limit} shown). \`${cmd('scan')}\` lists them all.`);
    out.push('');
  };
  section('Fixed', doc.fixed, { fixed: true });
  // A safe fix is not work for a person: it waits for `fix`. It has its own list, so "Needs you" is only what a person has to decide.
  const safe = doc.safeFixes.length;
  section('Safe fixes not made yet', doc.safeFixes, { severity: true }, `\`${cmd('fix')}\` makes ${safe === 1 ? 'it' : 'them'} on its own.`);
  // The ones that change what the code does are the tool's to make too, once someone has read them: not work for the person, and not safe to do unasked.
  const asked = doc.reviewFixes.length;
  section('The tool can make these if you ask', doc.reviewFixes, { severity: true }, `${asked === 1 ? 'It changes' : 'They change'} what the code does, so read the diff first: \`${cmd('fix --dry-run --tier review')}\`. The same command without --dry-run makes ${asked === 1 ? 'it' : 'them'}.`);
  section('Needs you', doc.needsYou, { severity: true }, 'No patch exists for these: the line says how to make the change by hand.');
  section('Advisories', doc.advisories);
  if (!doc.fixed.length && !safe && !asked && !doc.needsYou.length && !doc.advisories.length) {
    out.push(doc.unreadable ? 'Nothing found in what the scan could read.' : 'Nothing found that this tool looks for.', '');
  }
  if (doc.newSinceFirstScan) out.push(`${doc.newSinceFirstScan} of these ${doc.newSinceFirstScan === 1 ? 'was' : 'were'} not in the first scan: ${doc.newSinceFirstScan === 1 ? 'it came' : 'they came'} with later edits.`, '');
  const { level, clauses, means } = doc.verification;
  out.push(`**How this was checked:** ${level}: ${means ?? level}. ${clauses.map((c, i) => (i ? c : c[0].toUpperCase() + c.slice(1))).join('; ')}.`);
  return `${out.join('\n')}\n`;
}

/** The report in the JSON shape of the other commands, with the findings left now and the text. */
export function reportJson(doc, { project, scan, markdown, timingMs }) {
  return {
    ...documentJson({ tool: doc.tool, project, scan, verification: doc.verification.level, timingMs }),
    report: {
      fixed: doc.fixed,
      safe_fixes: doc.safeFixes,
      review_fixes: doc.reviewFixes,
      needs_you: doc.needsYou,
      advisories: doc.advisories,
      new_since_first_scan: doc.newSinceFirstScan,
      how_checked: doc.verification.clauses,
      markdown,
    },
  };
}

export { findingJson };
