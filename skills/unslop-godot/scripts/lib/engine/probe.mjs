// `probe`: play a scene in the real engine at two frame rates and at two physics tick rates, and
// see which nodes end up somewhere else. Code that moves a node by a fixed amount each frame, or
// puts `delta` in the wrong place, behaves differently on a 144 Hz monitor than on a 30 fps
// laptop. Reading the code finds some of it; playing the game shows it.
//
// Everything runs in a throw-away copy of the project. The probe script is added to the copy as an
// autoload through its override.cfg; the project's own files are never touched.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../rules/index.mjs'; // the suspects come from the rules, which register themselves when they are loaded
import { judge, parseRun, populations, summarize } from './probe-compare.mjs';
import { makeSandbox, plain, runGodot } from './oracle.mjs';
import { scanProject } from './scan.mjs';

const PROBE_SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'probe', 'unslop_probe.gd');
const PROBE_FILE = 'unslop_probe_autoload.gd';
const AUTOLOAD = 'UnslopProbe';

export const DEFAULTS = Object.freeze({ seconds: 3, fps: [30, 144], ticks: [30, 120], referenceFps: 60 });

/** Rules that explain a node that moves differently at another frame rate or tick rate. */
export const RATE_RULES = ['D001', 'D002', 'D003', 'D005'];

export const LIMITS = [
  'The probe plays the scene for a few seconds with scripted key presses. It cannot see what happens later, behind a menu, or in answer to the mouse.',
  'It follows 2D and 3D nodes that have a script, and every physics body and camera. Nodes the game spawns while it plays are followed from the next sample on.',
  'A physics simulation (RigidBody) legitimately differs between tick rates, so a difference there is reported as unclear, not as a fault.',
  'Two runs of a scene that uses the real clock or reseeds the random numbers cannot be compared. When something differs, one more run with the same settings tells these apart.',
];

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/** The game time between two samples: a whole number of frames at every frame rate in the plan. */
export function sampleStep(rates, least = 0.25) {
  const unit = 1 / rates.reduce((g, r) => gcd(g, r), rates[0]);
  return unit * Math.ceil(least / unit - 1e-9);
}

/** The engine runs of a probe, in the order they are made. */
export function planRuns({ seconds = DEFAULTS.seconds, fps = DEFAULTS.fps, ticks = DEFAULTS.ticks, referenceFps = DEFAULTS.referenceFps } = {}) {
  const step = sampleStep([...fps, referenceFps]);
  const make = (id, kind, rate, tickRate, label) => {
    const frames = Math.max(1, Math.round(seconds * rate));
    return { id, kind, fps: rate, ticks: tickRate, frames, stepFrames: Math.max(1, Math.round(step * rate)), label };
  };
  return {
    step,
    runs: [
      make('frame-a', 'frame', fps[0], null, `${fps[0]} fps`),
      make('frame-b', 'frame', fps[1], null, `${fps[1]} fps`),
      make('physics-a', 'physics', referenceFps, ticks[0], `${ticks[0]} ticks/s`),
      make('physics-b', 'physics', referenceFps, ticks[1], `${ticks[1]} ticks/s`),
    ],
  };
}

/** `move_right:0-2,jump:0.5`: hold an action between two times, or tap it at one. */
export function parseActions(text, project) {
  const plan = [];
  for (const raw of String(text).split(',')) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(.+):(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/.exec(part);
    if (!m) return { error: `"${part}" is not action:from-to or action:at. For example move_right:0-2,jump:0.5.` };
    const action = m[1];
    const from = Number(m[2]);
    const to = m[3] === undefined ? Math.round((from + 0.1) * 1000) / 1000 : Number(m[3]);
    if (to <= from) return { error: `"${part}" ends before it starts.` };
    if (!project.config.inputActions.has(action) && !action.startsWith('ui_')) {
      const known = [...project.config.inputActions.keys()].slice(0, 8);
      return { error: `The project has no input action called "${action}"${known.length ? `. Its actions include ${known.join(', ')}` : ' and defines none'}.` };
    }
    plan.push({ action, from, to });
  }
  return plan.length ? { plan } : { error: 'No action was given.' };
}

const MOVES = ['move_right', 'right', 'player_right', 'walk_right', 'ui_right', 'move_forward', 'forward', 'ui_up'];

/** Hold the action that most likely moves the player to the right, for two seconds. */
export function defaultActions(project, seconds = DEFAULTS.seconds) {
  const names = [...project.config.inputActions.keys()];
  const action = MOVES.find((n) => names.includes(n)) ?? names.find((n) => /right|east/i.test(n)) ?? names.find((n) => /forward|north|up$/i.test(n)) ?? 'ui_right';
  return [{ action, from: 0, to: Math.min(2, seconds) }];
}

const clock = (n) => String(Math.round(n * 1000) / 1000);
const inSeconds = (ms) => {
  const n = Math.max(1, Math.round(ms / 1000));
  return `${n} second${n === 1 ? '' : 's'}`;
};
export const actionText = (plan) => plan.map((p) => `${p.action}:${clock(p.from)}-${clock(p.to)}`).join(',');

/** "holding move_right from 0 to 2 s and tapping jump at 0.5 s" */
export function describeActions(plan) {
  return plan.map((p) => (Math.abs(p.to - p.from - 0.1) < 1e-9 ? `tapping ${p.action} at ${clock(p.from)} s` : `holding ${p.action} from ${clock(p.from)} to ${clock(p.to)} s`)).join(' and ');
}

export function resolveScene(project, scene) {
  const named = scene ?? project.config.mainScene;
  if (!named) return { error: 'The project has no main scene (run/main_scene). Name the scene to play with --scene res://path/to/scene.tscn.' };
  const res = named.startsWith('res://') ? named : `res://${named.replace(/^\.\//, '')}`;
  const file = project.scenes.get(res);
  if (!file || !file.rel.endsWith('.tscn')) return { error: `${res} is not a scene of this project. Scenes: ${[...project.scenes.values()].filter((s) => s.rel.endsWith('.tscn')).slice(0, 6).map((s) => s.res).join(', ') || 'none'}.` };
  return { res };
}

/** The override.cfg of a run: the probe as an autoload, and a physics tick rate if the run asks for one. */
export function probeOverride(existing, tickRate) {
  const lines = ['[autoload]', '', `${AUTOLOAD}="*res://${PROBE_FILE}"`];
  if (tickRate) lines.push('', '[physics]', '', `common/physics_ticks_per_second=${tickRate}`);
  return `${existing?.trim() ? `${existing.trimEnd()}\n\n` : ''}${lines.join('\n')}\n`;
}

const dim = (run) => {
  const first = Object.values(run.samples[0]?.nodes ?? {})[0];
  return first?.p?.length === 3 ? 3 : 2;
};

/** The static findings that could explain a script's behaviour: the rules about rates, in that script. */
function suspectLookup(project, scan) {
  const byFile = new Map();
  for (const f of scan.findings) {
    if (!byFile.has(f.file)) byFile.set(f.file, []);
    byFile.get(f.file).push({ rule: f.id, file: f.file, line: f.line, message: f.message });
  }
  return (script) => {
    const rel = script ? project.scripts.get(script)?.rel : null;
    return rel ? (byFile.get(rel) ?? []) : [];
  };
}

/**
 * @param project   an opened Project
 * @param options   binary (as describeBinary gives it), relation, scene, seconds, fps, ticks, referenceFps, actions
 *                  (a plan from parseActions), track (names or classes), timeoutMs, importTimeoutMs, run, onStep,
 *                  rawDir (a folder that gets what every engine run printed)
 */
export async function probeProject(project, options) {
  const {
    binary, relation = 'unknown', scene, seconds = DEFAULTS.seconds, fps = DEFAULTS.fps, ticks = DEFAULTS.ticks, referenceFps = DEFAULTS.referenceFps,
    actions, track = [], timeoutMs = 60_000, importTimeoutMs = 180_000, run = runGodot, onStep = () => {}, rawDir = null,
  } = options;
  const plan = planRuns({ seconds, fps, ticks, referenceFps });
  const started = Date.now();
  const result = {
    ran: false, complete: false, binary: { path: binary.path, version: binary.version, channel: binary.channel }, relation, scene, seconds,
    input: { plan: actions, text: actionText(actions) }, step: plan.step, track,
    variants: { frame: [plan.runs[0].label, plan.runs[1].label], physics: [plan.runs[2].label, plan.runs[3].label] },
    runs: [], nodes: [], populations: [], summary: null, control: null, errors: [], notes: [], limits: LIMITS, ms: 0,
    timedOut: false, crashed: false, refused: false,
  };
  const sandbox = makeSandbox(project.root);
  try {
    copyFileSync(PROBE_SOURCE, join(sandbox.root, PROBE_FILE));
    const overridePath = join(sandbox.root, 'override.cfg');
    const existing = existsSync(overridePath) ? readFileSync(overridePath, 'utf8') : '';
    const base = ['--path', sandbox.root];

    onStep({ step: 'import' });
    const imported = await run(binary.path, [...base, '--import'], { cwd: sandbox.root, timeoutMs: importTimeoutMs });
    Object.assign(result, { timedOut: imported.timedOut, crashed: imported.crashed, refused: imported.refused });
    if (imported.refused || imported.crashed || imported.timedOut) {
      result.notes.push(imported.refused ? String(imported.out) : imported.crashed ? 'The engine crashed while it read the project, so no scene was played. No more engine runs are started in this session.' : `The engine did not finish reading the project in ${inSeconds(importTimeoutMs)}. Raise it with --timeout.`);
      return result;
    }
    result.ran = true;

    const play = async (spec, label = spec.label) => {
      writeFileSync(overridePath, probeOverride(existing, spec.ticks));
      const args = [
        ...base, '--fixed-fps', String(spec.fps), '--quit-after', String(spec.frames + 900), scene, '--',
        `fps=${spec.fps}`, `frames=${spec.frames}`, `step_frames=${spec.stepFrames}`, `actions=${result.input.text}`, `label=${spec.id}`,
        ...(track.length ? [`track=${track.join(',')}`] : []),
      ];
      onStep({ step: 'run', run: spec, label });
      const out = await run(binary.path, args, { cwd: sandbox.root, timeoutMs });
      if (rawDir) {
        mkdirSync(rawDir, { recursive: true });
        writeFileSync(join(rawDir, `${spec.id}.txt`), plain(String(out.out)));
      }
      const parsed = parseRun(out.out);
      const record = {
        id: spec.id, kind: spec.kind, label, fps: spec.fps, ticks: parsed.meta?.ticks ?? spec.ticks, frames: parsed.meta?.frames ?? 0,
        complete: parsed.complete && !out.timedOut && !out.crashed, tracked: parsed.meta?.tracked ?? 0,
        deltaMin: parsed.meta?.delta_min ?? null, deltaMax: parsed.meta?.delta_max ?? null,
        timedOut: out.timedOut, crashed: out.crashed, refused: out.refused, samples: parsed.samples.length,
      };
      result.runs.push(record);
      if (out.timedOut) result.timedOut = true;
      if (out.crashed) result.crashed = true;
      if (out.refused) result.refused = true;
      for (const e of parsed.errors) if (!result.errors.some((x) => x.message === e.message && x.at === e.at)) result.errors.push(e);
      if (parsed.probeErrors.length) result.notes.push(`The probe script itself reported: ${parsed.probeErrors[0].message}`);
      return { spec, record, parsed, out };
    };

    const done = {};
    for (const spec of plan.runs) {
      const r = await play(spec);
      done[spec.id] = r;
      if (r.out.refused || r.out.crashed) break;
    }
    const ok = (id) => done[id]?.record.complete;
    for (const spec of plan.runs) {
      if (done[spec.id] && !ok(spec.id)) {
        const r = done[spec.id];
        result.notes.push(r.out.timedOut ? `The ${spec.label} run did not finish in ${inSeconds(timeoutMs)}. Raise it with --timeout.` : r.out.crashed ? `The engine crashed in the ${spec.label} run.` : r.out.refused ? String(r.out.out) : `The ${spec.label} run ended before the probe finished. Engine output: ${plain(String(r.out.out)).trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`);
      }
    }

    const pairs = [];
    if (ok('frame-a') && ok('frame-b')) pairs.push({ kind: 'frame', a: done['frame-a'].parsed, b: done['frame-b'].parsed, labelA: plan.runs[0].label, labelB: plan.runs[1].label });
    if (ok('physics-a') && ok('physics-b')) pairs.push({ kind: 'physics', a: done['physics-a'].parsed, b: done['physics-b'].parsed, labelA: plan.runs[2].label, labelB: plan.runs[3].label });
    result.complete = pairs.length === 2;

    let nodes = judge(pairs);
    let counts = pairs.flatMap((p) => populations(p.a, p.b).map((x) => ({ ...x, kind: p.kind, labelA: p.labelA, labelB: p.labelB })));
    if ((nodes.some((n) => ['fail', 'warn', 'unclear'].includes(n.verdict)) || counts.length) && ok('frame-a') && !result.refused && !result.crashed) {
      // Something differs. Play the first run once more: if it differs from itself, the scene cannot be judged.
      const again = await play({ ...plan.runs[0], id: 'control' }, `${plan.runs[0].label}, again`);
      if (again.record.complete) {
        nodes = judge(pairs, { control: { a: done['frame-a'].parsed, b: again.parsed } });
        result.control = { complete: true, label: again.record.label, unstable: nodes.filter((n) => n.frame?.noisy || n.physics?.noisy).length };
        const noisy = new Set(populations(done['frame-a'].parsed, again.parsed).map((x) => x.script));
        counts = counts.filter((x) => !noisy.has(x.script));
        if (noisy.size) result.notes.push('The scene does not play the same way twice (it uses the real clock or reseeds the random numbers), so how many nodes it spawns cannot be compared.');
      } else {
        result.notes.push('The repeated run did not finish, so it is not known whether the scene plays the same way twice. The verdicts are those of the four runs.');
      }
    }

    const scripts = [...new Set([...nodes.map((n) => n.script), ...counts.map((x) => x.parentScript)].filter(Boolean))].map((s) => project.scripts.get(s)?.rel).filter(Boolean);
    const scan = scripts.length ? scanProject(project, { only: RATE_RULES, files: scripts }) : { findings: [], suppressed: [], stats: null, unusedSuppressions: [], internalErrors: [] };
    const dimension = ok('frame-a') ? dim(done['frame-a'].parsed) : 2;
    for (const n of nodes) n.dim = dimension;
    const suspects = suspectLookup(project, scan);
    for (const n of nodes) n.suspects = suspects(n.script);
    for (const x of counts) x.suspects = suspects(x.parentScript);
    result.nodes = nodes;
    result.populations = counts;
    result.summary = { ...summarize(nodes), populations: counts.length };
    result.scan = scan;
    if (result.complete && !nodes.length) result.notes.push('The scene has no 2D or 3D node with a script, and no physics body or camera, to follow.');
    else if (result.complete && result.summary.still === nodes.length) result.notes.push(`Nothing moved. The probe was ${describeActions(actions)}. A scene that waits for a click or another key needs --actions.`);
  } finally {
    sandbox.cleanup();
    result.ms = Date.now() - started;
  }
  return result;
}
