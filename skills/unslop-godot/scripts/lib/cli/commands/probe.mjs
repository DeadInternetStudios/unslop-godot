// `probe`: play a scene at two frame rates and two physics tick rates, on a copy of the project,
// and say which nodes end up somewhere else. See engine/probe.mjs for how.

import { DEFAULTS, defaultActions, describeActions, parseActions, probeProject, resolveScene } from '../../engine/probe.mjs';
import { findGodotBinaries, namedSkipSentences } from '../../engine/oracle.mjs';
import { scanProject } from '../../engine/scan.mjs';
import { documentJson, snakeKeys } from '../../schema.mjs';
import { recordProbe, recordScan } from '../../state.mjs';
import { resolveVersions } from '../../version.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { noStateYet, openFromArgs, packageVersion, stateNote } from '../context.mjs';
import { pluralize, useColor, wrapText } from '../format.mjs';
import { io } from '../io.mjs';

const FAIL_ON = ['fail', 'warn', 'never'];

function paint(enabled) {
  const wrap = (code) => (s) => (enabled ? `\u001b[${code}m${s}\u001b[0m` : s);
  return { red: wrap(31), yellow: wrap(33), dim: wrap(2), bold: wrap(1), green: wrap(32) };
}

const trim = (s) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);
const fmt = (x) => {
  const a = Math.abs(x);
  return trim(a >= 100 ? x.toFixed(0) : a >= 10 ? x.toFixed(1) : a >= 1 ? x.toFixed(2) : x.toFixed(3));
};
const pct = (d) => (d >= 0.095 ? `${Math.round(d * 100)}%` : `${trim((d * 100).toFixed(1))}%`);
const unitOf = (n) => (n.dim === 3 ? 'units' : 'px');
const shortPath = (path) => path.replace(/^\/root\//, '');

/** `label` (what the terminal shows) then text that wraps under itself. `visible` is the label's width without colour codes. */
function hang(label, visible, text, total = 100) {
  const lines = wrapText(text, Math.max(30, total - visible), '').split('\n');
  return lines.map((line, i) => (i === 0 ? `${label}${line}` : `${' '.repeat(visible)}${line}`)).join('\n');
}

function pairLine(n, which) {
  const pair = n[which];
  const name = which === 'frame' ? 'frame rate' : 'physics rate';
  const rot = pair.what === 'rotation';
  const covers = rot ? `turns ${fmt(pair.a.turned)} and ${fmt(pair.b.turned)} rad` : `covers ${fmt(pair.a.travelled)} and ${fmt(pair.b.travelled)} ${unitOf(n)}`;
  const apart = rot ? `${fmt(pair.gap)} rad` : `${fmt(pair.gap)} ${unitOf(n)}`;
  return `${name} (${pair.labelA} against ${pair.labelB}): ${covers}; ${apart} apart at ${fmt(pair.t)} s, ${pct(pair.drift)} of the distance`;
}

function nodeBlock(n, c, nodes) {
  const out = [];
  const tint = n.verdict === 'fail' ? c.red : c.yellow;
  out.push(`${tint(n.verdict === 'fail' ? 'FAIL' : 'WARN')}  ${c.bold(shortPath(n.path))}${n.script ? c.dim(`  ${n.script.replace(/^res:\/\//, '')}`) : ''}`);
  for (const which of ['frame', 'physics']) {
    const pair = n[which];
    if (pair && ['fail', 'warn'].includes(pair.verdict)) out.push(hang('      ', 6, pairLine(n, which)));
  }
  const unclear = ['frame', 'physics'].map((w) => n[w]).find((p) => p?.verdict === 'unclear');
  if (unclear) out.push(hang('      ', 6, 'The other rate is unclear: a run of the same settings differs as well, or this is a physics simulation.'));
  if (n.suspects.length) {
    for (const s of n.suspects.slice(0, 3)) out.push(hang('      ', 6, `${c.dim('likely cause:')} ${s.file}:${s.line} ${s.rule} ${s.message}`));
  } else if (n.script) {
    out.push(hang('      ', 6, c.dim(`no rule of unslop-godot points at ${n.script.replace(/^res:\/\//, '')}: read how it changes the position or rotation, and whether the amount depends on delta.`)));
  }
  const followers = nodes.filter((x) => x.follows === n.path);
  if (followers.length) out.push(c.dim(`      ${pluralize(followers.length, 'node')} below it move with it: ${followers.slice(0, 4).map((x) => shortPath(x.path).split('/').pop()).join(', ')}${followers.length > 4 ? ', …' : ''}`));
  return out.join('\n');
}

export function renderText(result, c, { limit = 12 } = {}) {
  const out = [];
  out.push(`${c.bold('Played')} ${result.scene} in Godot ${result.binary.version} for ${fmt(result.seconds)} s of game time, ${describeActions(result.input.plan)}.`);
  const { frame, physics } = result.variants;
  out.push(c.dim(`Every node followed was compared at ${frame[0]} and ${frame[1]}, and at ${physics[0]} and ${physics[1]}, at the same moments of game time.`));
  for (const note of result.notes) out.push(c.dim(wrapText(note, 100)));
  out.push('');

  const nodes = result.nodes;
  const bad = nodes.filter((n) => ['fail', 'warn'].includes(n.verdict) && !n.follows);
  for (const n of bad.slice(0, limit)) out.push(nodeBlock(n, c, nodes));
  if (bad.length > limit) out.push(c.dim(`…and ${pluralize(bad.length - limit, 'more node')} that differ (--json lists all)`));
  for (const p of result.populations) {
    const rate = p.kind === 'frame' ? 'frame' : 'physics';
    const first = (t) => (t === null ? 'never' : `at ${fmt(t)} s`);
    out.push(`${c.red('FAIL')}  ${c.bold(`${p.script.replace(/^res:\/\//, '')} nodes`)}  ${p.a} at ${p.labelA}, ${p.b} at ${p.labelB}`);
    out.push(hang('      ', 6, `The first one appears ${first(p.firstA)} in the first run and ${first(p.firstB)} in the second, so how many there are, and when they come, follows the ${rate} rate. Something is counted in ${p.kind === 'frame' ? 'frames' : 'ticks'} instead of seconds.`));
    for (const s of (p.suspects ?? []).slice(0, 3)) out.push(hang('      ', 6, `${c.dim('likely cause:')} ${s.file}:${s.line} ${s.rule} ${s.message}`));
  }
  if (bad.length || result.populations.length) out.push('');

  for (const n of nodes.filter((x) => x.verdict === 'unclear')) {
    const pair = ['frame', 'physics'].map((w) => n[w]).find((p) => p?.verdict === 'unclear');
    const why = pair?.noisy ? 'It differs between two runs of the same settings, so the scene (the real clock or random numbers) cannot be compared.' : 'A physics simulation legitimately differs between tick rates; the probe cannot tell a fault from that.';
    out.push(hang(`${c.dim('UNCLEAR')}  `, 9, `${shortPath(n.path)}: ${pct(pair?.drift ?? 0)} apart. ${why}`));
  }
  const agree = nodes.filter((n) => n.verdict === 'ok' && !n.partial);
  if (agree.length) {
    const names = agree.slice(0, 6).map((n) => shortPath(n.path).split('/').pop()).join(', ');
    out.push(`${c.green('AGREE')}  ${pluralize(agree.length, 'node')}: ${names}${agree.length > 6 ? ', …' : ''}  ${c.dim(`(largest difference ${pct(Math.max(...agree.map((n) => n.drift)))})`)}`);
  }
  const partly = nodes.filter((n) => n.verdict === 'ok' && n.partial);
  if (partly.length) {
    const names = partly.slice(0, 6).map((n) => shortPath(n.path).split('/').pop()).join(', ');
    out.push(hang(`${c.dim('PARTLY')} `, 7, c.dim(`${pluralize(partly.length, 'node')} could be compared at one rate only, because they are spawned at another moment at the other rate: ${names}${partly.length > 6 ? ', …' : ''}`)));
  }
  const still = nodes.filter((n) => n.verdict === 'still');
  if (still.length) out.push(`${c.dim('STILL')}  ${pluralize(still.length, 'node')} did not move: ${still.slice(0, 6).map((n) => shortPath(n.path).split('/').pop()).join(', ')}${still.length > 6 ? ', …' : ''}`);
  if (result.control?.complete) {
    out.push(c.dim(result.control.unstable ? `A run repeated with the same settings differed for ${pluralize(result.control.unstable, 'node')}: those are marked unclear.` : 'A run repeated with the same settings played the same way, so the differences come from the rates.'));
  }
  if (result.errors.length) {
    out.push('');
    out.push(c.bold(`The game printed ${pluralize(result.errors.length, 'error')} while it ran`));
    for (const e of result.errors.slice(0, 4)) out.push(wrapText(`${c.dim(e.file ? `${e.file.replace(/^res:\/\//, '')}:${e.line}` : e.at)} ${e.message}`, 100, '  '));
    if (result.errors.length > 4) out.push(c.dim(`  …and ${result.errors.length - 4} more (--json lists all)`));
  }
  out.push('');
  const s = result.summary;
  const parts = s ? [`${s.fail + result.populations.length} differ`, s.warn ? `${s.warn} warn` : null, `${s.ok - s.partial} agree`, s.partial ? `${s.partial} partly` : null, s.unclear ? `${s.unclear} unclear` : null, s.still ? `${s.still} still` : null].filter(Boolean) : ['no comparison'];
  out.push(`${c.bold('unslop-godot probe')} ${c.dim('·')} ${parts.join(` ${c.dim('·')} `)} ${c.dim(`· ${pluralize(result.runs.length, 'engine run')} · ${Math.round(result.ms / 1000)} s`)}`);
  return out.join('\n');
}

function pairJson(p) {
  if (!p) return null;
  return {
    verdict: p.verdict, drift: p.drift, what: p.what, at_seconds: p.t, gap: p.gap, moved: p.moved, noisy: p.noisy,
    a: { label: p.labelA, travelled: p.a.travelled, turned: p.a.turned, end: p.a.end },
    b: { label: p.labelB, travelled: p.b.travelled, turned: p.b.turned, end: p.b.end },
  };
}

export function probeJson(result) {
  return {
    scene: result.scene,
    seconds: result.seconds,
    complete: result.complete,
    input: { text: result.input.text, actions: result.input.plan },
    sample_step_seconds: result.step,
    runs: result.runs.map((r) => ({ id: r.id, kind: r.kind, label: r.label, fps: r.fps, physics_ticks: r.ticks, frames: r.frames, complete: r.complete, tracked: r.tracked, samples: r.samples, delta_min: r.deltaMin, delta_max: r.deltaMax, timed_out: r.timedOut, crashed: r.crashed })),
    nodes: result.nodes.map((n) => ({
      path: n.path, class: n.class, script: n.script, verdict: n.verdict, drift: n.drift, follows: n.follows, partial: n.partial,
      frame_rate: pairJson(n.frame), physics_rate: pairJson(n.physics),
      suspects: n.suspects.map((s) => ({ rule: s.rule, file: `res://${s.file}`, line: s.line, message: s.message })),
    })),
    populations: result.populations.map((p) => ({
      script: p.script, kind: p.kind, parent: p.parent, parent_script: p.parentScript,
      a: { label: p.labelA, count: p.a, first_seconds: p.firstA }, b: { label: p.labelB, count: p.b, first_seconds: p.firstB },
      suspects: (p.suspects ?? []).map((x) => ({ rule: x.rule, file: `res://${x.file}`, line: x.line, message: x.message })),
    })),
    summary: snakeKeys(result.summary),
    control: result.control,
    engine_errors: result.errors,
    notes: result.notes,
    limits: result.limits,
    timed_out: result.timedOut,
    crashed: result.crashed,
  };
}

const whole = (value, name, [low, high]) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < low || n > high) throw new Error(`${name} takes whole numbers from ${low} to ${high}, not "${value}"`);
  return n;
};

function pair(list, name, range, fallback) {
  if (list === undefined) return fallback;
  const values = Array.isArray(list) ? list : [list];
  if (values.length !== 2) throw new Error(`${name} takes two numbers, for example ${name} ${fallback.join(',')}`);
  const [a, b] = values.map((v) => whole(v, name, range));
  if (a === b) throw new Error(`${name} needs two different numbers, not ${a} twice`);
  return [a, b];
}

export async function probe(argv) {
  const args = parseArgs(argv, SPECS.probe);
  const { project, ctx } = openFromArgs(args);
  const say = (text) => io.out(`${text}\n`);
  const fail = (text) => io.err(`${text}\n`);

  let seconds;
  let fps;
  let ticks;
  let timeoutS;
  try {
    seconds = args.opts.seconds === undefined ? DEFAULTS.seconds : Number(args.opts.seconds);
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 30) throw new Error(`--seconds takes a number from 1 to 30, not "${args.opts.seconds}"`);
    fps = pair(args.opts.fps, '--fps', [5, 500], DEFAULTS.fps);
    ticks = pair(args.opts.ticks, '--ticks', [5, 1000], DEFAULTS.ticks);
    timeoutS = args.opts.timeout === undefined ? 60 : Number(args.opts.timeout);
    if (!Number.isFinite(timeoutS) || timeoutS < 5) throw new Error(`--timeout takes a number of seconds (at least 5), not "${args.opts.timeout}"`);
    if (args.opts.fail_on !== undefined && !FAIL_ON.includes(args.opts.fail_on)) throw new Error(`--fail-on takes ${FAIL_ON.join(', ')}, not "${args.opts.fail_on}"`);
  } catch (err) {
    fail(`unslop-godot probe: ${err.message}.`);
    return 2;
  }

  const named = args.opts.binary ?? project.userConfig?.godotPath;
  const skipped = [];
  const found = resolveVersions({ project, binaries: findGodotBinaries({ explicit: named, search: !named, onSkip: (path, why) => skipped.push({ path, why }) }) });
  if (found.project.godot3) {
    fail(`This is a Godot 3 project. probe plays scenes in a Godot 4 engine, so there is nothing to run. ${ctx.cmd('scan')} still works on it.`);
    return 2;
  }
  if (!found.chosen) {
    const namedSentences = namedSkipSentences(skipped);
    fail(`No Godot binary was found, so no scene can be played.${namedSentences.length ? ` ${namedSentences.join(' ')}` : ''} Set GODOT_BIN to the Godot executable, or pass --binary <path>. ${ctx.cmd('version')} shows what was looked for.`);
    return 2;
  }

  const scene = resolveScene(project, args.opts.scene === true ? undefined : args.opts.scene);
  if (scene.error) {
    fail(`unslop-godot probe: ${scene.error}`);
    return 2;
  }
  let actions;
  if (typeof args.opts.actions === 'string') {
    const parsed = parseActions(args.opts.actions, project);
    if (parsed.error) {
      fail(`unslop-godot probe: ${parsed.error}`);
      return 2;
    }
    actions = parsed.plan;
  } else {
    actions = defaultActions(project, seconds);
  }

  // The closing report compares with the first scan of the session, so a probe that starts one makes it a full scan.
  const first = noStateYet(project);
  const kept = recordScan(project, scanProject(project));
  const progress = process.stderr.isTTY && !args.opts.json;
  const result = await probeProject(project, {
    binary: found.chosen,
    relation: found.relation,
    scene: scene.res,
    seconds,
    fps,
    ticks,
    actions,
    track: args.opts.track ?? [],
    timeoutMs: timeoutS * 1000,
    rawDir: typeof args.opts.raw === 'string' ? args.opts.raw : null,
    onStep: (step) => {
      if (!progress) return;
      fail(step.step === 'import' ? 'probe: letting the engine read the project…' : `probe: playing at ${step.label}…`);
    },
  });
  const label = project.facts.target.label;
  if (found.relation === 'newer') result.notes.unshift(`Godot ${found.chosen.version} is newer than the project's ${label}. The scene was played on the newer engine; behaviour that changed between the two versions is part of these numbers.`);
  if (found.relation === 'older') result.notes.unshift(`Godot ${found.chosen.version} is older than the project's ${label}. It may not load newer code; the errors the game printed are listed below.`);

  if (args.opts.json) {
    const doc = documentJson({
      tool: packageVersion(),
      project,
      scan: result.scan ?? { findings: [], suppressed: [], stats: null },
      binary: { ...found.chosen, relation: found.relation },
      timingMs: result.ms,
      extra: { probe: probeJson(result) },
    });
    say(JSON.stringify(doc, null, 2));
  } else if (!result.ran) {
    fail(result.notes.join('\n') || 'The engine could not be started.');
  } else {
    say(renderText(result, paint(useColor(process.stdout, args.opts))));
  }

  if (kept && first && !args.opts.json) io.err(stateNote(ctx));
  if (!result.ran || result.crashed || result.timedOut || result.refused || !result.complete) return 2;
  const failOn = args.opts.fail_on ?? 'fail';
  const s = result.summary;
  // The closing report says what was played and what it found, as long as something moved to be judged.
  const moving = s.nodes - s.still;
  if (moving > 0) {
    const differ = s.fail + s.warn + s.unclear;
    recordProbe(project, {
      outcome: s.fail + result.populations.length > 0 ? 'fail' : differ > 0 ? 'warn' : 'pass',
      summary: `of ${scene.res.slice('res://'.length)}: ${pluralize(moving, 'moving node')}, ${differ + result.populations.length} that differ`,
    });
  }
  if (failOn === 'never') return 0;
  if (s.fail + result.populations.length > 0) return 1;
  return failOn === 'warn' && s.warn > 0 ? 1 : 0;
}
