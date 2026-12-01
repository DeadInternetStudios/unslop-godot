// What the commands leave for each other, in `.unslop/state.json` inside the project.
//
// The report has to say what was fixed, and that needs a "before". The first full scan of a
// session writes it (the findings, as short records), `fix` adds what it changed, `check` and
// `probe` add what they verified, and `report` reads all of it and ends the session. A
// finding that was in the first scan and is no longer there is fixed, whoever fixed it: the
// tool, the model or the person.
//
// `.unslop/` ignores itself (see fix/backup.mjs), so none of this shows in `git status`.
// Everything here is best effort: a read-only folder or a damaged file never stops a command,
// and `UNSLOP_NO_STATE=1` turns the writing off.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha1 } from './project/text-file.mjs';

export const STATE_FILE = join('.unslop', 'state.json');
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;
const MAX_BASELINE = 400;

/** One value for everything the engine and the scan read: if it changes, a check is out of date. */
export function fingerprint(project) {
  const hash = createHash('sha1');
  const rows = [[project.configFile.rel, project.configFile.hash]];
  for (const f of project.scripts.values()) rows.push([f.rel, f.hash]);
  for (const f of project.scenes.values()) rows.push([f.rel, f.hash]);
  for (const f of project.shaders.values()) rows.push([f.rel, f.hash]);
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [rel, h] of rows) hash.update(`${rel}\0${h}\n`);
  return hash.digest('hex');
}

const empty = () => ({ schema: 1, session: null });

export function readState(root) {
  try {
    const data = JSON.parse(readFileSync(join(root, STATE_FILE), 'utf8'));
    return data && data.schema === 1 && typeof data === 'object' ? data : empty();
  } catch {
    return empty();
  }
}

/** Writes through a temp file so a crash cannot leave half a state. Returns whether it wrote. */
export function writeState(root, state) {
  if (process.env.UNSLOP_NO_STATE) return false;
  try {
    const dir = join(root, '.unslop');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.gitignore'), '*\n');
    const file = join(root, STATE_FILE);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(state, null, 1)}\n`);
    renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/** The session in progress, or null when there is none or it has been idle for too long. */
export function currentSession(state, now = new Date()) {
  const s = state.session;
  if (!s) return null;
  const idle = now.getTime() - new Date(s.updatedAt ?? s.startedAt).getTime();
  return Number.isFinite(idle) && idle <= SESSION_IDLE_MS ? s : null;
}

/** The short record kept for a finding: enough to say what it was and to recognise it again. */
export function brief(f) {
  const evidence = f.evidence ?? '';
  return {
    key: `${f.id}|${f.file}|${evidence}`,
    id: f.id,
    file: f.file,
    line: f.line,
    severity: f.severity,
    message: f.message,
    note: f.fix?.note ?? null,
    tier: f.fix?.tier ?? null,
    evidence,
  };
}

function update(root, now, change) {
  try {
    const state = readState(root);
    const next = change(state, currentSession(state, now));
    if (!next) return false;
    state.session = next;
    state.session.updatedAt = now.toISOString();
    return writeState(root, state);
  } catch {
    return false;
  }
}

function startSession(project, findings, now) {
  const list = findings.map(brief);
  return {
    startedAt: now.toISOString(),
    updatedAt: now.toISOString(),
    target: project.facts.target.label,
    baseline: { at: now.toISOString(), findings: list.slice(0, MAX_BASELINE), omitted: Math.max(0, list.length - MAX_BASELINE) },
    fixes: [],
    check: null,
    probe: null,
  };
}

/** A full scan (not one limited to some rules or files) starts the session if none is running. */
export function recordScan(project, result, { now = new Date(), full = true } = {}) {
  if (!full) return false;
  return update(project.root, now, (_state, session) => session ?? startSession(project, result.findings, now));
}

/** What `fix` changed. `before` are the findings it started from, for a session that has no baseline yet. */
export function recordFixes(project, fixResult, { now = new Date() } = {}) {
  if (fixResult.dryRun || fixResult.refused || !fixResult.applied.length) return false;
  return update(project.root, now, (_state, session) => {
    const s = session ?? startSession(project, fixResult.findingsBefore, now);
    for (const a of fixResult.applied) {
      s.fixes.push({ at: now.toISOString(), file: a.file, id: a.id, line: a.line, message: a.message, note: a.note ?? null, tier: a.tier });
    }
    // What each file held right after the fix, so that the report can tell a file nobody touched since.
    s.fixedFiles = { ...(s.fixedFiles ?? {}) };
    for (const f of fixResult.files ?? []) s.fixedFiles[f.rel] = sha1(f.after);
    return s;
  });
}

/** What an engine check verified, tied to the files it saw. */
export function recordCheck(project, check, { now = new Date(), scan = null } = {}) {
  const errors = check.findings.filter((f) => f.level === 'error').length;
  const warnings = check.findings.filter((f) => f.level === 'warning').length;
  return update(project.root, now, (_state, session) => {
    const s = session ?? startSession(project, scan?.findings ?? [], now);
    s.check = {
      at: now.toISOString(),
      fingerprint: fingerprint(project),
      binary: check.binary.version,
      relation: check.relation,
      strict: check.strict,
      deep: check.deep,
      files: check.files,
      checked: check.checked,
      complete: check.complete,
      errors,
      warnings,
      ms: check.ms,
      found: check.findings.slice(0, 30).map((f) => ({ level: f.level, file: f.file, line: f.line, message: f.message, rule: f.rule, explainedBy: f.explainedBy })),
    };
    return s;
  });
}

/** What the frame-rate probe found. `outcome` is 'pass', 'warn' or 'fail'. */
export function recordProbe(project, probe, { now = new Date() } = {}) {
  return update(project.root, now, (_state, session) => {
    const s = session ?? startSession(project, [], now);
    s.probe = { at: now.toISOString(), fingerprint: fingerprint(project), ...probe };
    return s;
  });
}

/** The report is written: the next scan starts a new "before". */
export function endSession(root) {
  if (!existsSync(join(root, STATE_FILE))) return false;
  const state = readState(root);
  state.session = null;
  return writeState(root, state);
}

const tokens = (text) => new Set(String(text).match(/\w+/g) ?? []);

/** How much of two lines of code is the same words, 0 to 1. */
function similarity(a, b) {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.size && !y.size) return 1;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  return shared / (x.size + y.size - shared);
}

const SAME_MISTAKE = 0.5;

/**
 * Which of the first scan's findings are gone and which are new. A finding is recognised by its
 * rule, file and the text of its line. One whose line was edited but is plainly the same mistake
 * (the same message, or mostly the same words on the line) is still there: neither fixed nor new.
 * @returns {{ fixed: object[], introduced: object[], now: object[] }} `now` are the current
 *   findings as short records
 */
export function compareWithBaseline(baseline, current) {
  const now = current.map(brief);
  const left = new Map();
  const bucket = (map, key) => map.get(key) ?? map.set(key, []).get(key);
  for (const b of baseline) bucket(left, b.key).push(b);
  const unmatched = [];
  for (const c of now) {
    const list = left.get(c.key);
    if (list?.length) list.shift();
    else unmatched.push(c);
  }
  const gone = [...left.values()].flat();
  const introduced = [];
  for (const c of unmatched) {
    const same = (g) => g.id === c.id && g.file === c.file;
    let at = gone.findIndex((g) => same(g) && g.message === c.message);
    if (at === -1) {
      let best = SAME_MISTAKE;
      gone.forEach((g, i) => {
        const score = same(g) ? similarity(g.evidence, c.evidence) : 0;
        if (score >= best) { best = score; at = i; }
      });
    }
    if (at === -1) introduced.push(c);
    else gone.splice(at, 1);
  }
  return { fixed: gone, introduced, now };
}
