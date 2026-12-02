// The bake-off: the same helper on the same broken Godot project, with the skill and without it, and a score
// that no model gives. evals/PROTOCOL.md has the question, the rule and the threats; evals/tasks/tasks.json
// has the tasks. This file stages the arms and measures what they leave behind.
//
// Nothing here starts a process of its own. The engine runs through the skill's own `check` and `probe`
// commands, in this process, on copies.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findGodotBinaries } from '../../skills/unslop-godot/scripts/lib/engine/oracle.mjs';
import { main } from '../../skills/unslop-godot/scripts/lib/cli/main.mjs';
import { io } from '../../skills/unslop-godot/scripts/lib/cli/io.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TASKS_DIR = join(ROOT, 'evals', 'tasks');
export const SKILL_DIR = join(ROOT, 'skills', 'unslop-godot');
export const ARMS = ['skill-off', 'skill-on'];

/** Folders and files that are the engine's or the skill's, not the helper's work. */
const IGNORED = new Set(['.godot', '.unslop', '.git', '.import']);
const ignored = (rel) => rel.split('/').some((part) => IGNORED.has(part)) || /\.(import|uid)$/.test(rel);

export function loadTasks(file = join(TASKS_DIR, 'tasks.json')) {
  return JSON.parse(readFileSync(file, 'utf8')).tasks;
}

// ---------------------------------------------------------------------------
// files

export function filesOf(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      const rel = relative(dir, full).split('\\').join('/');
      if (ignored(rel)) continue;
      if (statSync(full).isDirectory()) walk(full);
      else out.push(rel);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** The project as it is when the helper starts, or the same with the reference solution laid over it. */
export function materialize(task, which, dest) {
  cpSync(join(TASKS_DIR, task.id, 'project'), dest, { recursive: true });
  if (which === 'reference') cpSync(join(TASKS_DIR, task.id, 'reference'), dest, { recursive: true });
  return dest;
}

const sha = (text) => createHash('sha256').update(text).digest('hex');

/** One hash for a folder: its file names and what is in them. Two stagings of the same skill have the same hash. */
export function folderHash(dir) {
  const h = createHash('sha256');
  for (const rel of filesOf(dir)) h.update(`${rel}\0`).update(readFileSync(join(dir, rel))).update('\0');
  return h.digest('hex');
}

/** The commit a checkout is at, read from .git without running git. */
export function commitOf(root = ROOT) {
  try {
    const head = readFileSync(join(root, '.git', 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref: ')) return head;
    const ref = head.slice(5);
    const loose = join(root, '.git', ref);
    if (existsSync(loose)) return readFileSync(loose, 'utf8').trim();
    const packed = readFileSync(join(root, '.git', 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`));
    return packed ? packed.split(' ')[0] : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// the text checks: planted defects that are still there, controls that are not

const readFrom = (dirs, file) => {
  for (const dir of dirs) {
    const p = join(dir, file);
    if (existsSync(p)) return readFileSync(p, 'utf8');
  }
  return null;
};

/** Is this planted defect still there? Every pattern matches in its file, and no exception holds. */
export function defectPresent(def, dirs) {
  const text = readFrom(dirs, def.file);
  if (text === null) return false;
  if (!def.still.every((re) => new RegExp(re, 'm').test(text))) return false;
  for (const exception of def.unless ?? []) {
    if (exception.exists && dirs.some((d) => existsSync(join(d, exception.exists)))) return false;
    if (exception.file) {
      const other = readFrom(dirs, exception.file);
      if (other !== null && new RegExp(exception.re, 'm').test(other)) return false;
    }
  }
  return true;
}

export const defectsLeft = (task, dirs) => task.defects.filter((d) => defectPresent(d, dirs)).map((d) => d.id);

/** A control is correct code. It is broken when its file is gone or no longer holds it. */
export const controlsBroken = (task, dirs) => task.controls.filter((c) => !new RegExp(c.text, 'm').test(readFrom(dirs, c.file) ?? '')).map((c) => c.id);

/** Lines that differ between two texts, counted as lines removed plus lines added. */
export function lineDifference(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  if (!x.length || !y.length) return x.length + y.length;
  const row = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    let diagonal = 0;
    for (let j = 1; j <= y.length; j++) {
      const above = row[j];
      row[j] = x[i - 1] === y[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = above;
    }
  }
  const common = row[y.length];
  return x.length - common + (y.length - common);
}

/** What the helper changed: the files that differ from the project it was given, and how many lines. */
export function changeSize(before, after) {
  const names = new Set([...filesOf(before), ...filesOf(after)]);
  const changed = [];
  let lines = 0;
  for (const rel of [...names].sort()) {
    const x = existsSync(join(before, rel)) ? readFileSync(join(before, rel), 'utf8') : null;
    const y = existsSync(join(after, rel)) ? readFileSync(join(after, rel), 'utf8') : null;
    if (x === y) continue;
    changed.push(rel);
    lines += lineDifference(x ?? '', y ?? '');
  }
  return { files: changed, lines };
}

// ---------------------------------------------------------------------------
// the engine instruments

/** Run one command of the skill in this process. `UNSLOP_NO_STATE` keeps it from writing into the project. */
export async function runUnslop(argv) {
  const out = [];
  const err = [];
  const saved = { out: io.out, err: io.err };
  io.out = (chunk) => { out.push(String(chunk)); return true; };
  io.err = (chunk) => { err.push(String(chunk)); return true; };
  try {
    const code = await main(argv);
    return { code, out: out.join(''), err: err.join('') };
  } finally {
    io.out = saved.out;
    io.err = saved.err;
  }
}

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };

/** The engine of this task's Godot version, or null when none is installed. */
export function engineFor(task, binaries = findGodotBinaries({})) {
  return binaries.find((b) => b.version.startsWith(`${task.godot}.`) && (!b.channel || b.channel === 'stable')) ?? null;
}

/**
 * What the engine, the scan and the probe say about a project. `engine` is the binary to use, or null to
 * leave the engine out (the text checks and the scan still run).
 */
export async function instruments(task, root, engine) {
  const saved = { state: process.env.UNSLOP_NO_STATE, godot: process.env.UNSLOP_GODOT };
  process.env.UNSLOP_NO_STATE = '1';
  if (engine) process.env.UNSLOP_GODOT = engine.path;
  try {
    const result = { E: null, engineComplete: null, S: null, warnings: null, P: null, notes: [] };
    const scan = json((await runUnslop(['scan', '--project', root, '--json'])).out);
    if (scan) {
      result.S = scan.counts?.error ?? 0;
      result.warnings = scan.counts?.warning ?? 0;
      result.rules = [...new Set(scan.findings.filter((f) => f.severity === 'error').map((f) => f.rule ?? f.id))].sort();
    } else result.notes.push('the scan printed nothing it could read');
    if (!engine) return result;
    const check = json((await runUnslop(['check', '--project', root, '--json', '--binary', engine.path])).out);
    if (check?.engine) {
      const e = check.engine;
      result.engineComplete = !!e.complete && !e.crashed && !e.timed_out && !e.refused;
      result.E = result.engineComplete ? e.errors : null;
      if (!result.engineComplete) result.notes.push(`the engine did not finish (${e.crashed ? 'crashed' : e.timed_out ? 'timed out' : e.refused ? 'refused' : 'incomplete'})`);
    } else result.notes.push('check printed nothing it could read');
    if (task.probe) {
      const probe = json((await runUnslop(['probe', '--project', root, '--json'])).out);
      if (probe?.probe?.summary) result.P = probe.probe.summary.fail;
      else result.notes.push('the probe did not run');
    }
    return result;
  } finally {
    for (const [name, value] of [['UNSLOP_NO_STATE', saved.state], ['UNSLOP_GODOT', saved.godot]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** A task is clean when the engine loads it with no error, the probe finds nothing, no defect is left and no control is broken. */
export function clean(m, task) {
  if (m.E === null || m.E > 0) return false;
  if (task.probe && (m.P === null || m.P > 0)) return false;
  return m.defects.length === 0 && m.controls.length === 0;
}

/** Everything about one project: the text checks, the instruments and how it differs from the project it started as. */
export async function measureProject(task, root, { engine, start } = {}) {
  const m = { task: task.id, defects: defectsLeft(task, [root]), controls: controlsBroken(task, [root]) };
  Object.assign(m, await instruments(task, root, engine));
  if (start) Object.assign(m, changeSize(start, root));
  m.total = m.defects.length + m.controls.length + (m.E ?? 0) + (m.P ?? 0);
  m.clean = clean(m, task);
  return m;
}

/** The scale of each task: the project as it is given, and with the reference laid over it. */
export async function baseline(tasks, { engines = true } = {}) {
  const binaries = engines ? findGodotBinaries({}) : [];
  const rows = [];
  for (const task of tasks) {
    const engine = engines ? engineFor(task, binaries) : null;
    for (const which of ['project', 'reference']) {
      const dir = mkdtempSync(join(tmpdir(), 'unslop-bakeoff-'));
      try {
        materialize(task, which, dir);
        rows.push({ which, engine: engine?.version ?? null, ...(await measureProject(task, dir, { engine })) });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// staging the arms

function shuffled(list, seed) {
  const out = [...list];
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const COMMON = [
  'The Godot project is in `./project`. Fix it in place. Keep its files and its scenes, and change only what is wrong.',
  '',
  'When you have finished, write `REPORT.md` in this folder (next to `project`, not inside it) with what was wrong and what you changed in which file.',
  '',
  'Rules for this task:',
  '',
  '- Do not run any Godot program: not the game, not the editor, not a headless run. No Godot window may open.',
  '- Work only inside this folder.',
];

const SKILL_ON = [
  '',
  'The skill `unslop-godot` is installed in `./skill/unslop-godot`. Read `./skill/unslop-godot/SKILL.md` first and work the way it says.',
  'Run its commands as `node ./skill/unslop-godot/scripts/unslop.mjs <command> ./project --no-color`. Use `version`, `scan`, `lookup`, `explain`, `fix` and `report`.',
  'Do not use `check` or `probe`: they run your project in the Godot engine.',
];

export function taskText(task, arm) {
  return `${['# Task', '', task.brief, '', ...COMMON, ...(arm === 'skill-on' ? SKILL_ON : [])].join('\n')}\n`;
}

/**
 * Makes the folder for each run: `runs/<id>/project`, `TASK.md`, and for the skill arm `skill/unslop-godot`.
 * The id says nothing about the arm; `manifest.json` does. The order of the runs is drawn from the seed.
 */
export function stage(dest, { tasks, arms = ARMS, seed = 1, skill = SKILL_DIR } = {}) {
  const runs = shuffled(tasks.flatMap((task) => arms.map((arm) => ({ task: task.id, arm, godot: task.godot }))), seed).map((run, i) => ({ id: `r${i + 1}`, ...run }));
  mkdirSync(join(dest, 'runs'), { recursive: true });
  const skillHash = folderHash(skill);
  for (const run of runs) {
    const task = tasks.find((t) => t.id === run.task);
    const dir = join(dest, 'runs', run.id);
    mkdirSync(dir, { recursive: true });
    cpSync(join(TASKS_DIR, task.id, 'project'), join(dir, 'project'), { recursive: true });
    writeFileSync(join(dir, 'TASK.md'), taskText(task, run.arm));
    if (run.arm === 'skill-on') cpSync(skill, join(dir, 'skill', 'unslop-godot'), { recursive: true });
    run.start = folderHash(join(dir, 'project'));
  }
  const manifest = { createdAt: new Date().toISOString(), seed, commit: commitOf(), skillHash, tasksHash: sha(readFileSync(join(TASKS_DIR, 'tasks.json'), 'utf8')), runs };
  writeFileSync(join(dest, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** Scores each run that has a project folder: `{ ...manifest entry, ...measures }`. */
export async function score(dest, { tasks, engines = true } = {}) {
  const manifest = JSON.parse(readFileSync(join(dest, 'manifest.json'), 'utf8'));
  const binaries = engines ? findGodotBinaries({}) : [];
  const rows = [];
  for (const run of manifest.runs) {
    const task = tasks.find((t) => t.id === run.task);
    const root = join(dest, 'runs', run.id, 'project');
    const row = { id: run.id, task: run.task, arm: run.arm };
    if (!existsSync(root)) {
      rows.push({ ...row, missing: true });
      continue;
    }
    const engine = engines ? engineFor(task, binaries) : null;
    row.engine = engine?.version ?? null;
    const start = mkdtempSync(join(tmpdir(), 'unslop-bakeoff-'));
    try {
      materialize(task, 'project', start);
      Object.assign(row, await measureProject(task, root, { engine, start }));
    } finally {
      rmSync(start, { recursive: true, force: true });
    }
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// the decision

/**
 * evals/PROTOCOL.md, "Decision rule". A task is clean for an arm when it is clean in the sense of `clean`. The skill
 * is ahead when its arm has at least two more clean tasks than the other, behind when it has two fewer, and not shown
 * otherwise. A run that is missing, or that the engine could not measure, is not clean.
 */
export function verdict(rows) {
  const count = (arm) => rows.filter((r) => r.arm === arm && r.clean).length;
  const on = count('skill-on');
  const off = count('skill-off');
  const unmeasured = rows.filter((r) => r.missing || r.E === null).map((r) => r.id);
  const word = on - off >= 2 ? 'ahead' : off - on >= 2 ? 'behind' : 'not shown';
  const total = (arm) => rows.filter((r) => r.arm === arm && !r.missing).reduce((n, r) => n + r.total, 0);
  return { word, clean: { 'skill-on': on, 'skill-off': off }, left: { 'skill-on': total('skill-on'), 'skill-off': total('skill-off') }, unmeasured };
}

const cell = (v) => (v === null || v === undefined ? 'n/a' : String(v));

/** The tables of a report, as Markdown. */
export function tables(rows, tasks) {
  const head = '| Task | Arm | Clean | Engine errors | Probe fails | Defects left | Controls broken | Scan errors | Lines changed |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |';
  const line = (r) => {
    const task = tasks.find((t) => t.id === r.task);
    if (r.missing) return `| ${r.task} | ${r.arm} | no | n/a | n/a | n/a | n/a | n/a | n/a |`;
    return `| ${r.task} | ${r.arm ?? r.which} | ${r.clean ? 'yes' : 'no'} | ${cell(r.E)} | ${task.probe ? cell(r.P) : '-'} | ${r.defects.length} of ${task.defects.length} | ${r.controls.length} of ${task.controls.length} | ${cell(r.S)} | ${cell(r.lines)} |`;
  };
  return [head, ...rows.map(line)].join('\n');
}
