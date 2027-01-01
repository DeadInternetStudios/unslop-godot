// Reading what the probe printed, and saying whether two runs of the same scene agree.
// Pure functions: no engine, no files. The run itself lives in probe.mjs.
//
// A run is the scene played for the same game time. The probe prints one line per sample with
// the position and rotation of every tracked node. Two runs agree when each node ends up, at
// every sample, where the other run has it, give or take the one physics tick the first frame
// of a run may be ahead.

import { HOST_NOISE, plain } from './oracle.mjs';

export const MARK = '@@UNSLOP_PROBE@@ ';
export const DONE = '@@UNSLOP_PROBE_DONE@@ ';

/** Under this share of the distance a node covered, two runs agree. */
export const AGREE_BELOW = 0.02;
/** From this share on they plainly differ; in between is a warning. */
export const DIFFER_FROM = 0.1;

const MIN_PATH = 1; // distance units; a node that covered less did not move
const MIN_TURN = 0.05; // radians
const STILL_PATH = 0.5;
const STILL_TURN = 0.02;
const SLACK_TICKS = 2;

export const VERDICTS = ['fail', 'warn', 'unclear', 'ok', 'still'];

/** The errors the game printed while it ran, once each. */
export function engineErrors(text) {
  const seen = new Set();
  const errors = [];
  const lines = plain(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const header = /^(?:SCRIPT )?ERROR: (.*)/.exec(lines[i]);
    if (!header) continue;
    // push_error() can contain line breaks. Never borrow the next error's location.
    let message = header[1].trim();
    let at = '';
    for (let j = i + 1; j < lines.length; j++) {
      if (/^(?:(?:SCRIPT )?ERROR|WARNING):/.test(lines[j])) break;
      const location = /^\s+at: (.*)/.exec(lines[j]);
      if (!location) continue;
      at = location[1].trim();
      if (j > i + 1) message = [message, ...lines.slice(i + 1, j)].join('\n').trim();
      i = j;
      break;
    }
    const key = `${message}|${at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const where = /\((res:\/\/[^:)]+):(\d+)\)/.exec(at);
    errors.push({ message, at, file: where?.[1] ?? null, line: where ? Number(where[2]) : null });
  }
  return errors;
}

/** What one engine run printed: the samples, the closing line, and the errors of the game. */
export function parseRun(text) {
  const samples = [];
  let meta = null;
  for (const line of String(text).split(/\r?\n/)) {
    const at = line.indexOf(MARK);
    if (at >= 0) {
      try {
        samples.push(JSON.parse(line.slice(at + MARK.length)));
      } catch { /* a line cut short by a crash */ }
      continue;
    }
    const end = line.indexOf(DONE);
    if (end >= 0) {
      try {
        meta = JSON.parse(line.slice(end + DONE.length));
      } catch { /* same */ }
    }
  }
  const errors = engineErrors(String(text));
  return {
    samples,
    meta,
    complete: !!meta && samples.length > 1,
    errors: errors.filter((e) => !/unslop_probe/.test(e.at) && !HOST_NOISE.test(e.message)), // what the engine says as it shuts down is not the game's
    probeErrors: errors.filter((e) => /unslop_probe/.test(e.at)),
  };
}

function seriesOf(run) {
  const out = new Map();
  for (const sample of run.samples) {
    for (const [path, node] of Object.entries(sample.nodes ?? {})) {
      if (!out.has(path)) out.set(path, { class: node.class, script: node.script || null, points: [] });
      out.get(path).points.push({ t: sample.t, tick: sample.tick ?? 0, p: node.p, r: node.r });
    }
  }
  return out;
}

const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
const wrap = (x) => {
  const turn = 2 * Math.PI;
  let y = (x + Math.PI) % turn;
  if (y < 0) y += turn;
  return y - Math.PI;
};

/** The angle between two rotations: radians for 2D, unit quaternions for 3D. */
function turn(a, b) {
  if (typeof a === 'number') return Math.abs(wrap(a - b));
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, dot));
}

/** Total change between samples, and the fastest change in one physics tick. `skip` holds the steps that are not movement. */
function travel(points, measure, skip = new Set()) {
  let total = 0;
  let peak = 0;
  for (let i = 1; i < points.length; i++) {
    if (skip.has(i)) continue;
    const d = measure(points[i - 1], points[i]);
    total += d;
    peak = Math.max(peak, d / Math.max(1, points[i].tick - points[i - 1].tick));
  }
  return { total, peak };
}

/**
 * The steps in which a node was put somewhere else instead of moving: a scroller that wraps round, a node set back
 * to a start. The node moves steadily before the step and after it (the two sides agree with each other, and are
 * more than dust), and the step itself is far from that motion. A burst, a dash, a node that sat and then moved
 * has no steady side, so it is not a jump. Returns step index (the sample it ends at) -> how far the node was put
 * beyond the steady motion.
 */
function jumpsOf(points) {
  const steps = points.slice(1).map((q, i) => q.p.map((x, k) => x - points[i].p[k]));
  const found = new Map();
  for (let i = 1; i < steps.length - 1; i++) {
    const before = steps[i - 1];
    const after = steps[i + 1];
    const typical = before.map((x, k) => (x + after[k]) / 2);
    const steady = Math.hypot(...typical);
    if (steady < MIN_PATH) continue; // a node that sat still and was moved is not a node that jumped
    const apart = Math.hypot(...before.map((x, k) => x - after[k]));
    if (apart >= 0.25 * steady) continue; // the two sides are not the same motion
    const jump = steps[i].map((x, k) => x - typical[k]);
    if (Math.hypot(...jump) >= 0.5 * steady) found.set(i + 1, jump);
  }
  return found;
}

const round = (n, places = 3) => Math.round(n * 10 ** places) / 10 ** places;

function comparePoints(pointsA, pointsB) {
  const at = new Map(pointsB.map((x) => [x.t, x]));
  const A = [];
  const B = [];
  for (const x of pointsA) {
    const y = at.get(x.t);
    if (y) {
      A.push(x);
      B.push(y);
    }
  }
  if (A.length < 2) return null;
  // At one sample a scroller that wraps has wrapped in one run and not yet in the other: the two are a whole jump apart.
  // That is the same place, so a gap of a jump (either way) is no gap.
  const jumpsA = jumpsOf(A);
  const jumpsB = jumpsOf(B);
  const skip = new Set([...jumpsA.keys(), ...jumpsB.keys()]);
  const shifts = [...jumpsA.values(), ...jumpsB.values()].flatMap((j) => [j, j.map((x) => -x)]);
  const gapOf = (x, y) => Math.min(dist(x, y), ...shifts.map((j) => Math.hypot(...x.map((v, k) => v - y[k] - j[k]))));
  const moveA = travel(A, (x, y) => dist(x.p, y.p), skip);
  const moveB = travel(B, (x, y) => dist(x.p, y.p), skip);
  const turnA = travel(A, (x, y) => turn(x.r, y.r));
  const turnB = travel(B, (x, y) => turn(x.r, y.r));
  const slack = SLACK_TICKS * Math.max(moveA.peak, moveB.peak);
  const turnSlack = SLACK_TICKS * Math.max(turnA.peak, turnB.peak);
  const path = Math.max(moveA.total, moveB.total);
  const spin = Math.max(turnA.total, turnB.total);
  let worst = { drift: 0, t: A[A.length - 1].t, what: 'position', gap: 0 };
  for (let i = 0; i < A.length; i++) {
    const gap = gapOf(A[i].p, B[i].p);
    const drift = Math.max(0, gap - slack) / Math.max(path, MIN_PATH);
    if (drift > worst.drift) worst = { drift, t: A[i].t, what: 'position', gap };
    const angle = turn(A[i].r, B[i].r);
    const spun = Math.max(0, angle - turnSlack) / Math.max(spin, MIN_TURN);
    if (spun > worst.drift) worst = { drift: spun, t: A[i].t, what: 'rotation', gap: angle };
  }
  const end = (P) => P[P.length - 1].p;
  return {
    drift: worst.drift,
    t: worst.t,
    what: worst.what,
    gap: round(worst.gap),
    moved: Math.max(moveA.total, moveB.total) >= STILL_PATH || Math.max(turnA.total, turnB.total) >= STILL_TURN,
    a: { travelled: round(moveA.total), turned: round(turnA.total), end: end(A) },
    b: { travelled: round(moveB.total), turned: round(turnB.total), end: end(B) },
  };
}

/** What a drift means for one node. `rigid`: a physics solver legitimately differs between tick rates. */
export function verdictFor(drift, { moved = true, rigid = false } = {}) {
  if (!moved) return 'still';
  if (drift < AGREE_BELOW) return 'ok';
  if (rigid) return 'unclear';
  return drift < DIFFER_FROM ? 'warn' : 'fail';
}

/**
 * Compares two runs node by node. Each comparison is
 * { kind: 'frame' | 'physics', a: run, b: run, labelA, labelB }: the same scene at two frame
 * rates, or at two physics tick rates. `control` is a pair of runs made with the same settings:
 * a node that differs there as well cannot be judged, so it is called unclear.
 */
export function judge(comparisons, { control = null } = {}) {
  const nodes = new Map();
  const noisy = new Set();
  if (control) {
    const first = seriesOf(control.a);
    const second = seriesOf(control.b);
    for (const [path, s] of first) {
      const other = second.get(path);
      if (!other) {
        noisy.add(path);
        continue;
      }
      const r = comparePoints(s.points, other.points);
      if (r?.moved && r.drift >= AGREE_BELOW) noisy.add(path);
    }
  }
  for (const c of comparisons) {
    const A = seriesOf(c.a);
    const B = seriesOf(c.b);
    for (const [path, s] of A) {
      const other = B.get(path);
      // A node that came into the scene at another moment in the other run is a spawn that
      // happens at a different time: its movement cannot be compared, `populations` reports it.
      if (!other || s.points[0].t !== other.points[0].t) continue;
      const r = comparePoints(s.points, other.points);
      if (!r) continue;
      if (!nodes.has(path)) nodes.set(path, { path, class: s.class, script: s.script, frame: null, physics: null });
      const entry = nodes.get(path);
      const rigid = c.kind === 'physics' && /^RigidBody/.test(s.class);
      const unstable = noisy.has(path) && r.drift >= AGREE_BELOW;
      const verdict = unstable ? 'unclear' : verdictFor(r.drift, { moved: r.moved, rigid });
      entry[c.kind] = { ...r, drift: round(r.drift, 4), verdict, labelA: c.labelA, labelB: c.labelB, noisy: unstable };
    }
  }
  const result = [...nodes.values()].map((n) => {
    const verdicts = [n.frame?.verdict, n.physics?.verdict].filter(Boolean);
    const verdict = VERDICTS.find((v) => verdicts.includes(v)) ?? 'still';
    const drift = Math.max(n.frame?.drift ?? 0, n.physics?.drift ?? 0);
    return { ...n, verdict, drift, partial: !n.frame || !n.physics };
  });
  const bad = new Set(result.filter((n) => n.verdict === 'fail' || n.verdict === 'warn').map((n) => n.path));
  for (const n of result) {
    n.follows = null;
    if (!bad.has(n.path)) continue;
    const parts = n.path.split('/'); // ['', 'root', 'Main', 'Boss']: /root is the window, which is never tracked
    for (let i = parts.length - 1; i > 2; i--) {
      const parent = parts.slice(0, i).join('/');
      if (bad.has(parent)) {
        n.follows = parent;
        break;
      }
    }
  }
  result.sort((x, y) => VERDICTS.indexOf(x.verdict) - VERDICTS.indexOf(y.verdict) || y.drift - x.drift || x.path.localeCompare(y.path));
  return result;
}

/**
 * Scripts whose nodes are not as many at the end of one run as at the end of the other: a
 * spawner that counts frames makes more enemies at a high frame rate. `first` is when the
 * first node of the script shows up in each run, `parent` the node they are added under.
 */
export function populations(a, b) {
  const survey = (run) => {
    const scripts = new Map();
    const owners = new Map(); // node path -> script, for the parents
    for (const sample of run.samples) for (const [path, node] of Object.entries(sample.nodes ?? {})) owners.set(path, node.script || null);
    for (const sample of run.samples) {
      for (const [path, node] of Object.entries(sample.nodes ?? {})) {
        if (!node.script) continue;
        if (!scripts.has(node.script)) scripts.set(node.script, { first: sample.t, seen: new Map() });
        const entry = scripts.get(node.script);
        entry.first = Math.min(entry.first, sample.t);
        if (!entry.seen.has(path)) entry.seen.set(path, sample.t);
      }
    }
    const last = run.samples[run.samples.length - 1];
    const result = new Map();
    for (const [script, entry] of scripts) {
      const alive = Object.entries(last?.nodes ?? {}).filter(([, n]) => n.script === script).map(([path]) => path);
      const parents = new Map();
      for (const path of entry.seen.keys()) {
        const parent = path.slice(0, path.lastIndexOf('/'));
        parents.set(parent, (parents.get(parent) ?? 0) + 1);
      }
      const parent = [...parents.entries()].sort((p, q) => q[1] - p[1])[0]?.[0] ?? null;
      result.set(script, { count: alive.length, first: entry.first, parent, parentScript: parent ? owners.get(parent) ?? null : null });
    }
    return result;
  };
  const x = survey(a);
  const y = survey(b);
  const out = [];
  for (const script of new Set([...x.keys(), ...y.keys()])) {
    const m = x.get(script);
    const n = y.get(script);
    if ((m?.count ?? 0) === (n?.count ?? 0)) continue;
    out.push({ script, a: m?.count ?? 0, b: n?.count ?? 0, firstA: m?.first ?? null, firstB: n?.first ?? null, parent: (m ?? n).parent, parentScript: (m ?? n).parentScript });
  }
  return out.sort((p, q) => Math.abs(q.a - q.b) - Math.abs(p.a - p.b) || p.script.localeCompare(q.script));
}

/** `ok` counts every node that agreed; `partial` of them were compared at one rate only. */
export function summarize(nodes) {
  const counts = Object.fromEntries(VERDICTS.map((v) => [v, 0]));
  for (const n of nodes) counts[n.verdict]++;
  const moving = nodes.filter((n) => n.verdict !== 'still');
  const worst = moving.reduce((m, n) => Math.max(m, n.drift), 0);
  return { nodes: nodes.length, ...counts, partial: nodes.filter((n) => n.verdict === 'ok' && n.partial).length, worstDrift: round(worst, 4) };
}
