// The probe: reading what the engine printed, judging two runs, planning them, and the whole
// command against a stand-in engine. What the real engine printed for the planted lab is stored
// in tests/fixtures/probe/runs (4.2.2 and 4.7.2, line for line the same).

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeProbeEngine, LAB_WORLD } from './fake-probe.mjs';
import { FIXTURES, lib, runCli, withState } from './helpers.mjs';

const posix = process.platform !== 'win32';
const compare = await lib('engine/probe-compare.mjs');
const probe = await lib('engine/probe.mjs');
const { openProject } = await lib('project/project.mjs');
const { resetEngineHealth } = await lib('engine/oracle.mjs');
const { invocation } = await lib('cli/context.mjs');
for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key];

const LAB = join(FIXTURES, 'probe', 'lab');
const RUNS = join(FIXTURES, 'probe', 'runs');
const IDS = ['frame-a', 'frame-b', 'physics-a', 'physics-b', 'control'];
const capture = (version) => Object.fromEntries(IDS.map((id) => [id, compare.parseRun(readFileSync(join(RUNS, version, `${id}.txt`), 'utf8'))]));
const real = capture('4.2.2');
const realPairs = (set = real) => [
  { kind: 'frame', a: set['frame-a'], b: set['frame-b'], labelA: '30 fps', labelB: '144 fps' },
  { kind: 'physics', a: set['physics-a'], b: set['physics-b'], labelA: '30 ticks/s', labelB: '120 ticks/s' },
];
const byName = (nodes) => Object.fromEntries(nodes.map((n) => [n.path.split('/').pop(), n]));

// ---------------------------------------------------------------------------
// what the engine printed

test('a run is read from the lines between sentinels; the engine banner and other text are skipped', () => {
  const run = real['frame-a'];
  assert.equal(run.complete, true);
  assert.equal(run.samples.length, 10); // t = 0, then every third of a second up to 3
  assert.deepEqual(run.samples.map((s) => s.t).slice(0, 3), [0, 0.3333, 0.6667]);
  assert.equal(run.meta.fps, 30);
  assert.equal(run.meta.frames, 90);
  assert.equal(run.meta.godot, '4.2.2');
  assert.deepEqual(run.errors, []);
});

test('the same scene printed the same numbers on Godot 4.2.2 and 4.7.2', () => {
  const other = capture('4.7.2');
  for (const id of IDS) assert.deepEqual(other[id].samples, real[id].samples, id);
});

test('a run that was cut short is not complete, and a half-written line is skipped', () => {
  const text = readFileSync(join(RUNS, '4.2.2', 'frame-a.txt'), 'utf8');
  const cut = text.slice(0, text.indexOf('@@UNSLOP_PROBE_DONE@@'));
  const run = compare.parseRun(`${cut}@@UNSLOP_PROBE@@ {"t":9,"frame":270,"nodes":{"/root/Ma`);
  assert.equal(run.complete, false);
  assert.equal(run.meta, null);
  assert.equal(run.samples.length, 10);
});

test('the errors the game printed are collected once each; the probe\'s own are kept apart', () => {
  const text = [
    'SCRIPT ERROR: Invalid access to property or key \'x\' on a base object of type \'Nil\'.',
    '          at: _process (res://enemy.gd:12)',
    '\u001b[1;31mSCRIPT ERROR:\u001b[0;91m Invalid access to property or key \'x\' on a base object of type \'Nil\'.',
    '          at: _process (res://enemy.gd:12)',
    'ERROR: Something else',
    '   at: push_error (core/variant/variant_utility.cpp:1023)',
    'SCRIPT ERROR: probe broke',
    '          at: _sample (res://unslop_probe_autoload.gd:3)',
  ].join('\n');
  const run = compare.parseRun(text);
  assert.equal(run.errors.length, 2);
  assert.deepEqual(run.errors[0], { message: "Invalid access to property or key 'x' on a base object of type 'Nil'.", at: '_process (res://enemy.gd:12)', file: 'res://enemy.gd', line: 12 });
  assert.equal(run.errors[1].file, null);
  assert.equal(run.probeErrors.length, 1);
});

test('what the engine prints about itself as it shuts down is not an error of the game', () => {
  const text = [
    'ERROR: Resources still in use at exit (run with --verbose for details).',
    '   at: clear (core/io/resource.cpp:492)',
    'ERROR: 3 RID allocations of type \'N10RendererRD7Texture\' were leaked at exit.',
    '   at: _free_rids (servers/rendering/rendering_device.cpp:1)',
    'SCRIPT ERROR: Invalid call. Nonexistent function \'hit\' in base \'Nil\'.',
    '          at: _on_body_entered (res://bullet.gd:21)',
  ].join('\n');
  const run = compare.parseRun(text);
  assert.deepEqual(run.errors.map((e) => e.message), ["Invalid call. Nonexistent function 'hit' in base 'Nil'."]);
});

// ---------------------------------------------------------------------------
// judging what the real engine printed

test('the planted lab: each mistake is called out, at the rate that shows it', () => {
  const nodes = byName(compare.judge(realPairs()));
  assert.equal(nodes.Enemy.verdict, 'fail');
  assert.equal(nodes.Enemy.frame.verdict, 'fail');
  assert.equal(nodes.Enemy.physics.verdict, 'ok'); // position.x += 2 in _process does not care about the tick rate
  assert.equal(nodes.Enemy.frame.a.travelled, 180);
  assert.equal(nodes.Enemy.frame.b.travelled, 864);
  assert.equal(nodes.Walker.verdict, 'fail');
  assert.equal(nodes.Walker.physics.verdict, 'fail'); // velocity = speed * delta changes with the tick rate
  assert.equal(nodes.Walker.frame.verdict, 'ok'); // and does not change with the frame rate
  assert.equal(nodes.Walker.physics.a.travelled, 12); // 40 ticks of the sampled span at 30 per second
  assert.equal(nodes.Walker.physics.b.travelled, 3); // and a quarter of that at 120
  assert.equal(nodes.Cam.verdict, 'fail'); // lerp with a fixed weight: the camera trails by a different amount
  assert.ok(nodes.Cam.frame.drift > 0.1 && nodes.Cam.frame.drift < 0.15);
  assert.equal(nodes.Cam.frame.t, 2);
  assert.equal(nodes.Good.verdict, 'ok');
  assert.equal(nodes.Player.verdict, 'ok');
  assert.equal(nodes.Spawner.verdict, 'still');
});

test('the camera is caught only because every moment is compared, not just the end: it has caught up by then', () => {
  const cam = byName(compare.judge(realPairs())).Cam;
  const [x, y] = [cam.frame.a.end, cam.frame.b.end];
  assert.ok(Math.hypot(x[0] - y[0], x[1] - y[1]) / 400 < 0.02, 'the two runs end within 2% of each other');
  assert.ok(cam.frame.drift > 0.1);
});

test('nodes the game spawns at another moment are not compared, and are counted instead', () => {
  const pairs = realPairs();
  const nodes = byName(compare.judge(pairs));
  assert.equal(nodes.Bullet1.frame, null); // first appears at 1 s at 30 fps, at 0.33 s at 144 fps
  assert.equal(nodes.Bullet1.physics.verdict, 'ok'); // at 60 fps both runs spawn it at the same moment
  assert.equal(nodes.Bullet1.partial, true);
  assert.equal(nodes.Good.partial, false);
  const [counts] = compare.populations(pairs[0].a, pairs[0].b);
  assert.deepEqual(counts, { script: 'res://bullet.gd', a: 3, b: 14, firstA: 1, firstB: 0.3333, parent: '/root/Main/Spawner', parentScript: 'res://spawner_bad.gd' });
  assert.deepEqual(compare.populations(pairs[1].a, pairs[1].b), []);
});

test('a run repeated with the same settings clears nodes that agree and marks none; a scene that differs from itself is unclear', () => {
  const same = compare.judge(realPairs(), { control: { a: real['frame-a'], b: real.control } });
  assert.equal(byName(same).Enemy.verdict, 'fail');
  assert.ok(!same.some((n) => n.frame?.noisy || n.physics?.noisy));
  // the 144 fps run stands in for a repeat that came out differently
  const noisy = byName(compare.judge(realPairs(), { control: { a: real['frame-a'], b: real['frame-b'] } }));
  assert.equal(noisy.Enemy.verdict, 'unclear');
  assert.equal(noisy.Enemy.frame.noisy, true);
  assert.equal(noisy.Good.verdict, 'ok');
  assert.equal(noisy.Player.verdict, 'ok');
});

test('the summary counts the verdicts and the worst drift among nodes that moved', () => {
  const s = compare.summarize(compare.judge(realPairs()));
  assert.equal(s.fail, 3);
  assert.equal(s.still, 1);
  assert.equal(s.ok, 7); // Good, Player and the five bullets that were seen at two moments or more
  assert.equal(s.nodes, 11);
  assert.ok(s.worstDrift > 0.7);
});

// ---------------------------------------------------------------------------
// the arithmetic, on made-up runs

function synth({ fps, ticks = 60, seconds = 3, step = 1 / 3, nodes }) {
  const samples = [];
  const total = Math.round(seconds * fps);
  const every = Math.round(step * fps);
  for (let f = 0; f <= total; f++) {
    if (f % every && f !== total) continue;
    const t = f / fps;
    samples.push({
      t: Math.round(t * 1e4) / 1e4,
      frame: f,
      tick: Math.floor(t * ticks),
      nodes: Object.fromEntries(nodes.map((n) => [n.path, { class: n.class ?? 'Node2D', script: n.script ?? 'res://a.gd', p: n.at(t), r: n.turn ? n.turn(t) : 0 }])),
    });
  }
  return { samples, meta: { fps, ticks, frames: total }, complete: true, errors: [], probeErrors: [] };
}
const frames = (a, b) => [{ kind: 'frame', a, b, labelA: 'a', labelB: 'b' }];
const only = (list) => list[0];

test('what counts as the same, and what does not', () => {
  const { verdictFor } = compare;
  assert.equal(verdictFor(0.0199), 'ok');
  assert.equal(verdictFor(0.02), 'warn');
  assert.equal(verdictFor(0.0999), 'warn');
  assert.equal(verdictFor(0.1), 'fail');
  assert.equal(verdictFor(0.5, { moved: false }), 'still');
  assert.equal(verdictFor(0.5, { rigid: true }), 'unclear');
  assert.equal(verdictFor(0.01, { rigid: true }), 'ok');
});

test('a node that is one physics tick ahead is the same node: it is forgiven by the speed of two ticks', () => {
  // a dash of 300 px/s between 0.4 s and 0.7 s; one run is a tick (1/60 s) ahead of the other
  const dash = (shift) => (t) => [100 + 300 * Math.max(0, Math.min(0.3, t + shift - 0.4)), 50];
  const a = synth({ fps: 30, nodes: [{ path: '/root/Dash', at: dash(1 / 60) }] });
  const b = synth({ fps: 144, nodes: [{ path: '/root/Dash', at: dash(0) }] });
  assert.equal(only(compare.judge(frames(a, b))).verdict, 'ok');
  // the same dash at half the speed is not
  const slow = synth({ fps: 144, nodes: [{ path: '/root/Dash', at: (t) => [100 + 150 * Math.max(0, Math.min(0.3, t - 0.4)), 50] }] });
  assert.equal(only(compare.judge(frames(a, slow))).verdict, 'fail');
});

test('a scroller that wraps round is the same node when the runs wrap a tick apart, and a different node when its speed follows the frame rate', () => {
  // x goes left and is put back by 320 once the strip has gone by. At t = 4/3 the first run is a tick short of the edge and the second is at it:
  // one has wrapped, the other has not, and they are 316 apart for one sample. That is the same place on the loop.
  const loop = (speed, shift = 0) => (t) => [-((speed * (t + shift)) % 320), 0];
  const a = synth({ fps: 30, nodes: [{ path: '/root/Ground', at: loop(240, -1 / 60) }] });
  const b = synth({ fps: 144, nodes: [{ path: '/root/Ground', at: loop(240) }] });
  const same = only(compare.judge(frames(a, b)));
  assert.equal(same.verdict, 'ok');
  assert.ok(same.drift < 0.02, `drift ${same.drift}`);
  // 120 px/s at 30 fps and 576 px/s at 144 fps is a step of 4 px per frame: it wraps too, and it is not the same speed
  const slow = synth({ fps: 30, nodes: [{ path: '/root/Ground', at: loop(120) }] });
  const fast = synth({ fps: 144, nodes: [{ path: '/root/Ground', at: loop(576) }] });
  assert.equal(only(compare.judge(frames(slow, fast))).verdict, 'fail');
});

test('a drift between 2% and 10% is a warning; a node that moves in one run only is a failure', () => {
  const go = (speed) => (t) => [100 + speed * Math.min(t, 2), 0];
  const base = synth({ fps: 30, nodes: [{ path: '/root/A', at: go(200) }] });
  const near = synth({ fps: 144, nodes: [{ path: '/root/A', at: go(184) }] }); // 8% slower: 32 px of 400
  const result = only(compare.judge(frames(base, near)));
  assert.equal(result.verdict, 'warn');
  assert.ok(result.drift > 0.02 && result.drift < 0.1);
  const frozen = synth({ fps: 144, nodes: [{ path: '/root/A', at: () => [100, 0] }] });
  assert.equal(only(compare.judge(frames(base, frozen))).verdict, 'fail');
});

test('a node that does not move in either run is still, not fine', () => {
  const stay = synth({ fps: 30, nodes: [{ path: '/root/S', at: () => [5, 5] }] });
  const result = only(compare.judge(frames(stay, synth({ fps: 144, nodes: [{ path: '/root/S', at: () => [5, 5] }] }))));
  assert.equal(result.verdict, 'still');
});

test('a rigid body that differs between tick rates is unclear, not a failure; at the frame rate it is judged like any node', () => {
  const fall = (g) => (t) => [0, 0.5 * g * t * t];
  const mk = (g, fps, ticks) => synth({ fps, ticks, nodes: [{ path: '/root/Ball', class: 'RigidBody2D', at: fall(g) }] });
  const physics = [{ kind: 'physics', a: mk(300, 60, 30), b: mk(380, 60, 120), labelA: '30', labelB: '120' }];
  assert.equal(only(compare.judge(physics)).verdict, 'unclear');
  const frame = frames(mk(300, 30, 60), mk(380, 144, 60));
  assert.equal(only(compare.judge(frame)).verdict, 'fail');
});

test('rotation is judged too: a spinner that turns by the frame fails, and the same turn written another way does not', () => {
  const spin = (rate) => (t) => t * rate;
  const a = synth({ fps: 30, nodes: [{ path: '/root/Fan', at: () => [0, 0], turn: spin(1.5) }] });
  const b = synth({ fps: 144, nodes: [{ path: '/root/Fan', at: () => [0, 0], turn: spin(7.2) }] });
  const bad = only(compare.judge(frames(a, b)));
  assert.equal(bad.verdict, 'fail');
  assert.equal(bad.frame.what, 'rotation');
  // one run keeps counting past pi, the other wraps back to -pi: the same angles
  const wrapped = synth({ fps: 144, nodes: [{ path: '/root/Fan', at: () => [0, 0], turn: (t) => ((((t * 1.5 + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI }] });
  assert.equal(only(compare.judge(frames(a, wrapped))).verdict, 'ok');
});

test('3D rotations are compared as rotations: a quaternion and its negative are the same turn', () => {
  const quat = (rate, sign = 1) => (t) => [0, sign * Math.sin((t * rate) / 2), 0, sign * Math.cos((t * rate) / 2)];
  const mk = (fps, turn) => synth({ fps, nodes: [{ path: '/root/Spin3D', class: 'Node3D', at: () => [0, 0, 0], turn }] });
  assert.equal(only(compare.judge(frames(mk(30, quat(1)), mk(144, quat(1, -1))))).verdict, 'ok');
  assert.equal(only(compare.judge(frames(mk(30, quat(1)), mk(144, quat(2.4))))).verdict, 'fail');
});

test('a node child of a failing node says it follows it', () => {
  const run = (fps, step) => synth({ fps, nodes: [{ path: '/root/Main/Boss', at: (t) => [step * t, 0] }, { path: '/root/Main/Boss/Gun', at: (t) => [step * t + 5, 0] }, { path: '/root/Main/Other', at: (t) => [10 * t, 0] }] });
  const nodes = byName(compare.judge(frames(run(30, 60), run(144, 300))));
  assert.equal(nodes.Boss.follows, null);
  assert.equal(nodes.Gun.follows, '/root/Main/Boss');
  assert.equal(nodes.Other.verdict, 'ok');
});

test('the scene root is a node that a child follows, and the window above it is not', () => {
  const run = (fps, step) => synth({ fps, nodes: [{ path: '/root/Main', at: (t) => [step * t, 0] }, { path: '/root/Main/Pit/Gem', at: (t) => [step * t + 9, 0] }] });
  const nodes = byName(compare.judge(frames(run(30, 60), run(144, 300))));
  assert.equal(nodes.Main.follows, null);
  assert.equal(nodes.Gem.follows, '/root/Main');
});

test('failures come first, worst first; a node only one run has is left out', () => {
  const run = (fps, f) => synth({ fps, nodes: [{ path: '/root/Z', at: (t) => [50 * t * f, 0] }, { path: '/root/B', at: (t) => [50 * t * f * f, 0] }, { path: '/root/Ok', at: (t) => [50 * t, 0] }, ...(fps === 144 ? [{ path: '/root/Extra', at: () => [1, 1] }] : [])] });
  const list = compare.judge(frames(run(30, 1), run(144, 1.5)));
  assert.deepEqual(list.map((n) => n.path.split('/').pop()), ['B', 'Z', 'Ok']);
});

test('a node that wobbles by a fraction of a pixel agrees with itself: under a pixel of travel nothing is a share of anything', () => {
  // 0.6 px in three seconds; the other run is 0.023 px off all the way, which is under 2% of one pixel
  const a = synth({ fps: 30, nodes: [{ path: '/root/Wobble', at: (t) => [10 + 0.2 * t, 0] }] });
  const b = synth({ fps: 144, nodes: [{ path: '/root/Wobble', at: (t) => [10.023 + 0.2 * t, 0] }] });
  const r = only(compare.judge(frames(a, b)));
  assert.equal(r.frame.moved, true);
  assert.equal(r.verdict, 'ok');
});

test('a node that is not steady from run to run is unclear only where its two runs differ', () => {
  const go = (k) => (t) => [100 + 200 * t * k, 0];
  const calm = synth({ fps: 30, nodes: [{ path: '/root/Jitter', at: go(1) }] });
  const calmToo = synth({ fps: 144, nodes: [{ path: '/root/Jitter', at: go(1) }] });
  const shaken = synth({ fps: 30, nodes: [{ path: '/root/Jitter', at: go(1.3) }] }); // the repeat of the first run differs by 30%
  const agree = only(compare.judge(frames(calm, calmToo), { control: { a: calm, b: shaken } }));
  assert.equal(agree.verdict, 'ok', 'the two rates agree, so the unsteadiness does not matter');
  assert.equal(agree.frame.noisy, false);
  const off = synth({ fps: 144, nodes: [{ path: '/root/Jitter', at: go(1.08) }] });
  const differ = only(compare.judge(frames(calm, off), { control: { a: calm, b: shaken } }));
  assert.equal(differ.verdict, 'unclear', 'the rates differ and so does the repeat: nobody can say which is right');
  assert.equal(differ.frame.noisy, true);
});

test('a node the repeated run does not have is not steady either', () => {
  const go = (speed) => (t) => [100 + speed * t, 0];
  const first = synth({ fps: 30, nodes: [{ path: '/root/Odd', at: go(200) }] });
  const other = synth({ fps: 30, nodes: [{ path: '/root/Other', at: go(10) }] });
  const control = { a: first, b: other };
  assert.equal(only(compare.judge(frames(first, synth({ fps: 144, nodes: [{ path: '/root/Odd', at: go(150) }] })), { control })).verdict, 'unclear');
  assert.equal(only(compare.judge(frames(first, synth({ fps: 144, nodes: [{ path: '/root/Odd', at: go(200) }] })), { control })).verdict, 'ok');
});

test('a quarter-turn that one run is a tick ahead on is the same turn: rotation is forgiven like position', () => {
  const clamp = (shift, k) => (t) => k * Math.max(0, Math.min(0.3, t + shift - 0.4));
  const fan = (fps, turn) => synth({ fps, nodes: [{ path: '/root/Fan', at: () => [0, 0], turn }] });
  assert.equal(only(compare.judge(frames(fan(30, clamp(1 / 60, 6)), fan(144, clamp(0, 6))))).verdict, 'ok');
  assert.equal(only(compare.judge(frames(fan(30, clamp(1 / 60, 6)), fan(144, clamp(0, 3))))).verdict, 'fail', 'half the turn is not');
});

test('the list is ordered by verdict first, then by how far apart the runs ended, then by name', () => {
  const nodes = (fps) => {
    const speeds = fps === 30 ? { Zed: 200, Mid: 200, Amb: 200, Bok: 200 } : { Zed: 100, Mid: 170, Amb: 188, Bok: 200 };
    return synth({
      fps,
      nodes: [
        ...Object.entries(speeds).map(([name, speed]) => ({ path: `/root/${name}`, at: (t) => [100 + speed * t, 0] })),
        { path: '/root/Stl', at: (t) => [5 + (fps === 30 ? 0.4 / 3 : 0) * t, 0] }, // moves under half a pixel: still, though its two runs are far apart in proportion
      ],
    });
  };
  const list = compare.judge(frames(nodes(30), nodes(144)));
  assert.deepEqual(list.map((n) => [n.path.split('/').pop(), n.verdict]), [['Zed', 'fail'], ['Mid', 'fail'], ['Amb', 'warn'], ['Bok', 'ok'], ['Stl', 'still']]);
  assert.ok(list.find((n) => n.path.endsWith('Stl')).drift > list.find((n) => n.path.endsWith('Mid')).drift * 2, 'a still node can have the biggest drift, and still comes last');
});

test('a run is complete only when it closed properly and printed more than one sample', () => {
  const done = `${compare.DONE}{"fps":30,"frames":90}`;
  const sample = (t) => `${compare.MARK}${JSON.stringify({ t, frame: 0, nodes: {} })}`;
  assert.equal(compare.parseRun(done).complete, false);
  assert.equal(compare.parseRun(`${sample(0)}\n${done}`).complete, false);
  assert.equal(compare.parseRun(`${sample(0)}\n${sample(1)}\n${done}`).complete, true);
  assert.equal(compare.parseRun(`${sample(0)}\n${sample(1)}`).complete, false, 'no closing line');
});

test('the worst drift in a summary is that of a node that moved', () => {
  const s = compare.summarize([{ verdict: 'still', drift: 0.9 }, { verdict: 'ok', drift: 0.01 }]);
  assert.equal(s.worstDrift, 0.01);
  assert.equal(s.still, 1);
  assert.equal(compare.summarize([]).worstDrift, 0);
});

test('the same message at two places is two errors; the same message at the same place is one', () => {
  const text = 'ERROR: Invalid access\n   at: step (res://a.gd:3)\nERROR: Invalid access\n   at: step (res://b.gd:9)\nERROR: Invalid access\n   at: step (res://a.gd:3)\n';
  assert.deepEqual(compare.engineErrors(text).map((e) => [e.file, e.line]), [['res://a.gd', 3], ['res://b.gd', 9]]);
});

// ---------------------------------------------------------------------------
// the plan

test('the runs are planned so that every frame rate lands on the same moments of game time', () => {
  const { runs, step } = probe.planRuns();
  assert.deepEqual(runs.map((r) => [r.id, r.fps, r.ticks, r.frames, r.stepFrames]), [
    ['frame-a', 30, null, 90, 10],
    ['frame-b', 144, null, 432, 48],
    ['physics-a', 60, 30, 180, 20],
    ['physics-b', 60, 120, 180, 20],
  ]);
  assert.ok(Math.abs(step - 1 / 3) < 1e-12);
  assert.ok(Math.abs(probe.sampleStep([100], 0.07) - 0.07) < 1e-9, 'seven frames at 100 fps is 0.07 s, not eight frames, whatever the floating point says');
  for (const [fps, ticks, seconds] of [[[24, 60], [20, 90], 2], [[30, 144], [30, 120], 5], [[45, 100], [40, 80], 3]]) {
    const plan = probe.planRuns({ fps, ticks, seconds });
    for (const r of plan.runs) assert.ok(Math.abs(r.stepFrames / r.fps - plan.step) < 1e-9, `${r.id} at ${fps}`);
    assert.ok(plan.step >= 0.25 - 1e-9);
  }
});

test('actions: holds and taps, in the project\'s own words', () => {
  const project = openProject(LAB);
  assert.deepEqual(probe.parseActions('move_right:0-2,move_left:2.5', project).plan, [
    { action: 'move_right', from: 0, to: 2 },
    { action: 'move_left', from: 2.5, to: 2.6 },
  ]);
  assert.deepEqual(probe.parseActions('ui_accept:1', project).plan, [{ action: 'ui_accept', from: 1, to: 1.1 }]);
  assert.match(probe.parseActions('jump:0.5', project).error, /no input action called "jump".*move_right/);
  assert.match(probe.parseActions('move_right', project).error, /action:from-to/);
  assert.match(probe.parseActions('move_right:2-1', project).error, /ends before it starts/);
  assert.match(probe.parseActions('move_right:1-1', project).error, /ends before it starts/);
  assert.deepEqual(probe.parseActions('move_left:0.2', project).plan, [{ action: 'move_left', from: 0.2, to: 0.3 }], 'a tap lasts a tenth of a second, to the thousandth');
  assert.match(probe.parseActions(' , ', project).error, /No action/);
  assert.equal(probe.actionText([{ action: 'move_right', from: 0, to: 2 }]), 'move_right:0-2');
  assert.equal(probe.describeActions([{ action: 'move_right', from: 0, to: 2 }, { action: 'ui_accept', from: 1, to: 1.1 }]), 'holding move_right from 0 to 2 s and tapping ui_accept at 1 s');
});

test('without --actions the player holds the action that moves to the right, for two seconds', () => {
  const names = (...list) => ({ config: { inputActions: new Map(list.map((n) => [n, {}])) } });
  assert.deepEqual(probe.defaultActions(names('jump', 'move_left', 'move_right')), [{ action: 'move_right', from: 0, to: 2 }]);
  assert.equal(probe.defaultActions(names('left', 'right'))[0].action, 'right');
  assert.equal(probe.defaultActions(names('dash', 'p1_right'))[0].action, 'p1_right');
  assert.equal(probe.defaultActions(names('walk_forward'))[0].action, 'walk_forward');
  assert.equal(probe.defaultActions(names('jump'))[0].action, 'ui_right'); // the engine defines it in every project
  assert.equal(probe.defaultActions(names('move_right'), 1.5)[0].to, 1.5);
});

test('the override.cfg of a run adds the probe, keeps the project\'s own lines, and sets the tick rate only when asked', () => {
  const plain = probe.probeOverride('', null);
  assert.equal(plain, '[autoload]\n\nUnslopProbe="*res://unslop_probe_autoload.gd"\n');
  const merged = probe.probeOverride('[display]\n\nwindow/size/viewport_width=640\n', 30);
  assert.ok(merged.startsWith('[display]\n\nwindow/size/viewport_width=640\n\n[autoload]'));
  assert.ok(merged.endsWith('[physics]\n\ncommon/physics_ticks_per_second=30\n'));
});

test('the scene: the main one by default, a project path or a res:// path when named, an error when it is not a scene', () => {
  const project = openProject(LAB);
  assert.equal(probe.resolveScene(project).res, 'res://main.tscn');
  assert.equal(probe.resolveScene(project, 'three_d.tscn').res, 'res://three_d.tscn');
  assert.equal(probe.resolveScene(project, './three_d.tscn').res, 'res://three_d.tscn');
  assert.equal(probe.resolveScene(project, 'res://three_d.tscn').res, 'res://three_d.tscn');
  assert.match(probe.resolveScene(project, 'res://nope.tscn').error, /not a scene of this project.*main\.tscn/);
  assert.match(probe.resolveScene({ config: { mainScene: null }, scenes: new Map() }).error, /no main scene/);
  const resource = { config: { mainScene: null }, scenes: new Map([['res://theme.tres', { rel: 'theme.tres', res: 'res://theme.tres' }]]) }; // .tres files are in the scene list too
  assert.match(probe.resolveScene(resource, 'res://theme.tres').error, /not a scene of this project\. Scenes: none\./);
});

test('the probe script that is copied into the project is bundled with the skill and reads the arguments the command sends', () => {
  const source = readFileSync(join(FIXTURES, '..', '..', 'skills', 'unslop-godot', 'scripts', 'probe', 'unslop_probe.gd'), 'utf8');
  for (const key of ['fps', 'frames', 'step_frames', 'track', 'actions', 'label']) assert.match(source, new RegExp(`args.get\\("${key}"`), key);
  assert.match(source, /@@UNSLOP_PROBE@@ /);
  assert.match(source, /@@UNSLOP_PROBE_DONE@@ /);
  assert.match(source, /seed\(0\)/);
});

// ---------------------------------------------------------------------------
// the whole thing, against a stand-in engine

function setup({ world = LAB_WORLD, override = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-probe-test-'));
  const project = join(dir, 'game');
  cpSync(LAB, project, { recursive: true });
  if (override) writeFileSync(join(project, 'override.cfg'), override);
  const engine = fakeProbeEngine(dir, world);
  Object.assign(process.env, engine.env);
  const asked = () => readFileSync(engine.log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const cleanup = () => {
    for (const key of Object.keys(engine.env)) delete process.env[key];
    resetEngineHealth();
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, project, engine, asked, cleanup };
}

const snapshot = (root) => {
  const out = {};
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out[p.slice(root.length)] = readFileSync(p, 'utf8');
    }
  };
  walk(root);
  return out;
};

const CALM = { nodes: LAB_WORLD.nodes.filter((n) => ['Good', 'Player'].includes(n.path.split('/').pop())) };
const BINARY = (engine) => ({ path: engine.path, version: '4.2.2', channel: 'stable' });
const ACTIONS = [{ action: 'move_right', from: 0, to: 2 }];

test('the engine is started five times: once to read the project, then once per rate', { skip: !posix }, async () => {
  const t = setup({ world: CALM });
  try {
    const before = snapshot(t.project);
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    assert.equal(result.complete, true);
    const calls = t.asked();
    assert.equal(calls.length, 5);
    assert.ok(calls[0].argv.includes('--import'));
    const runs = calls.slice(1);
    assert.deepEqual(runs.map((c) => c.argv[c.argv.indexOf('--fixed-fps') + 1]), ['30', '144', '60', '60']);
    assert.deepEqual(runs.map((c) => c.argv[c.argv.indexOf('--quit-after') + 1]), ['990', '1332', '1080', '1080'], 'a run that hangs is stopped 900 frames after the end it was meant to reach');
    for (const c of runs) {
      assert.ok(c.argv.includes('--headless') && c.argv.includes('--xr-mode'), 'the safe flags come first');
      assert.equal(c.argv[c.argv.indexOf('--') - 1], 'res://main.tscn');
      assert.ok(c.argv.includes('actions=move_right:0-2'));
      assert.ok(c.argv.some((a) => /^step_frames=\d+$/.test(a)));
    }
    assert.ok(runs[0].argv.includes('frames=90') && runs[1].argv.includes('frames=432'));
    assert.deepEqual(runs.map((c) => /physics_ticks_per_second=(\d+)/.exec(c.override)?.[1] ?? null), [null, null, '30', '120']);
    for (const c of runs) {
      assert.match(c.override, /\[autoload\]\n\nUnslopProbe="\*res:\/\/unslop_probe_autoload\.gd"/);
      assert.equal(c.probeScript, true);
      assert.notEqual(c.root, t.project, 'the engine is pointed at a copy');
      assert.equal(existsSync(c.root), false, 'and the copy is gone afterwards');
    }
    assert.deepEqual(snapshot(t.project), before, 'the project itself is untouched');
  } finally {
    t.cleanup();
  }
});

test('the project\'s own override.cfg stays in the copy, and is left alone in the project', { skip: !posix }, async () => {
  const own = '[display]\n\nwindow/size/viewport_width=640\n';
  const t = setup({ override: own });
  try {
    await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    for (const c of t.asked().slice(1)) assert.ok(c.override.startsWith(own), 'the copy keeps the project\'s lines first');
    assert.equal(readFileSync(join(t.project, 'override.cfg'), 'utf8'), own);
  } finally {
    t.cleanup();
  }
});

test('the planted mistakes are found, with the rule that explains each in its script', { skip: !posix }, async () => {
  const t = setup();
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    const nodes = byName(result.nodes);
    assert.equal(nodes.Enemy.verdict, 'fail');
    assert.equal(nodes.Walker.verdict, 'fail');
    assert.equal(nodes.Cam.verdict, 'fail');
    assert.equal(nodes.Good.verdict, 'ok');
    assert.equal(nodes.Player.verdict, 'ok');
    assert.deepEqual(nodes.Enemy.suspects.map((s) => [s.rule, s.file, s.line]), [['D001', 'enemy_bad.gd', 4]]);
    assert.deepEqual(nodes.Walker.suspects.map((s) => s.rule), ['D002']);
    assert.deepEqual(nodes.Cam.suspects.map((s) => s.rule), ['D003']);
    assert.deepEqual(nodes.Good.suspects, []);
    assert.equal(nodes.Enemy.dim, 2);
    assert.equal(result.populations.length, 1);
    assert.equal(result.populations[0].script, 'res://bullet.gd');
    assert.deepEqual(result.populations[0].suspects.map((s) => [s.rule, s.file]), [['D005', 'spawner_bad.gd']]); // the script that spawns them
    assert.equal(result.control.complete, true, 'something differed, so a run was repeated');
    assert.equal(result.control.unstable, 0);
    assert.equal(t.asked().length, 6);
  } finally {
    t.cleanup();
  }
});

test('a scene that agrees at every rate costs five runs, not six, and says so', { skip: !posix }, async () => {
  const t = setup({ world: CALM });
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    assert.equal(result.summary.fail, 0);
    assert.equal(result.summary.ok, 2);
    assert.equal(result.control, null);
    assert.equal(t.asked().length, 5);
  } finally {
    t.cleanup();
  }
});

const SPAWNING = (extra = {}) => ({
  nodes: [LAB_WORLD.nodes[1], LAB_WORLD.nodes[3], LAB_WORLD.nodes[5]], // Good, Player, Spawner
  spawn: { ...LAB_WORLD.spawn, ...extra },
});

test('nodes that agree but a spawner that makes more of them at one frame rate still earns the repeated run', { skip: !posix }, async () => {
  const t = setup({ world: SPAWNING() });
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    assert.equal(result.summary.fail + result.summary.warn + result.summary.unclear, 0, 'every node that moves agrees');
    assert.equal(t.asked().length, 6, 'the import, four runs and the repeat');
    assert.equal(result.control.complete, true);
    assert.equal(result.populations.length, 1);
    assert.equal(result.populations[0].script, 'res://bullet.gd');
    assert.deepEqual([result.populations[0].a, result.populations[0].b], [3, 14]);
  } finally {
    t.cleanup();
  }
});

test('a spawner that makes a different number of nodes when nothing changed is left out of the comparison, and the result says so', { skip: !posix }, async () => {
  const t = setup({ world: SPAWNING({ noisyLabel: 'control', noisyEvery: 20 }) });
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    assert.equal(result.control.complete, true);
    assert.deepEqual(result.populations, []);
    assert.match(result.notes.join(' '), /does not play the same way twice.*how many nodes it spawns cannot be compared/);
  } finally {
    t.cleanup();
  }
});

test('a repeated run that does not finish is not used: the verdicts stand, and the result says the repeat is missing', { skip: !posix }, async () => {
  const t = setup({ world: { ...LAB_WORLD, hangOnLabel: 'control' } });
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS, timeoutMs: 5000 });
    assert.equal(result.complete, true, 'the four runs that matter finished');
    assert.equal(result.control, null);
    assert.equal(byName(result.nodes).Enemy.verdict, 'fail', 'one hung run does not turn every verdict into unclear');
    assert.equal(result.timedOut, true);
    assert.match(result.notes.join(' '), /The repeated run did not finish, so it is not known whether the scene plays the same way twice/);
  } finally {
    t.cleanup();
  }
});

test('a scene where nothing moves says so, and says what to try', { skip: !posix }, async () => {
  const idle = { nodes: [{ path: '/root/Main/Idle', class: 'Node2D', script: 'res://good_delta.gd', start: [1, 1], model: 'still' }] };
  const t = setup({ world: idle });
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    assert.equal(result.summary.still, 1);
    assert.match(result.notes.join(' '), /Nothing moved\. The probe was holding move_right from 0 to 2 s\. A scene that waits for a click or another key needs --actions\./);
    assert.equal(t.asked().length, 5, 'nothing differs, so nothing is repeated');
  } finally {
    t.cleanup();
  }
});

test('a 3D scene is followed in three dimensions', { skip: !posix }, async () => {
  const world = { nodes: [{ path: '/root/Main/Mover3D', class: 'Node3D', script: 'res://good_delta.gd', start: [0, 0, 0], model: 'second', speed: [1, 0, 0] }] };
  const t = setup({ world });
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    assert.equal(result.nodes.length, 1);
    assert.equal(result.nodes[0].dim, 3);
    assert.equal(result.nodes[0].verdict, 'ok');
  } finally {
    t.cleanup();
  }
});

test('--track limits what the probe follows, and the engine is told', { skip: !posix }, async () => {
  const t = setup();
  try {
    await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS, track: ['Player', 'Camera2D'] });
    assert.ok(t.asked().slice(1).every((c) => c.argv.includes('track=Player,Camera2D')));
  } finally {
    t.cleanup();
  }
});

test('an engine that crashes ends the probe: no more runs, and the result says why', { skip: !posix }, async () => {
  const t = setup({ world: { ...LAB_WORLD, crashOn: 144 } });
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS });
    assert.equal(result.crashed, true);
    assert.equal(result.complete, false);
    assert.equal(t.asked().length, 3); // import, 30 fps, 144 fps (the crash)
    assert.equal(result.runs.length, 2, 'the two runs that were started are the two that are reported');
    assert.equal(result.refused, false, 'the engine was not asked again, so nothing was refused');
    assert.match(result.notes.join(' '), /crashed in the 144 fps run/);
    assert.equal(existsSync(t.asked()[2].root), false);
  } finally {
    t.cleanup();
  }
});

test('a run that does not finish is cut off and named; the other runs still happen', { skip: !posix }, async () => {
  const t = setup({ world: { ...LAB_WORLD, hangOn: 30 } });
  try {
    const result = await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS, timeoutMs: 5000 });
    assert.equal(result.timedOut, true);
    assert.equal(result.complete, false);
    assert.match(result.notes.join(' '), /30 fps run did not finish in 5 seconds\./);
    assert.equal(t.asked().length, 5);
    const physics = result.nodes.filter((n) => n.physics);
    assert.ok(physics.length > 0 && result.nodes.every((n) => !n.frame), 'the physics pair was still judged');
  } finally {
    t.cleanup();
  }
});

test('--raw keeps what each run printed', { skip: !posix }, async () => {
  const t = setup();
  const raw = join(t.dir, 'raw');
  try {
    await probe.probeProject(openProject(t.project), { binary: BINARY(t.engine), scene: 'res://main.tscn', actions: ACTIONS, rawDir: raw });
    assert.deepEqual(readdirSync(raw).sort(), ['control.txt', 'frame-a.txt', 'frame-b.txt', 'physics-a.txt', 'physics-b.txt']);
    assert.match(readFileSync(join(raw, 'frame-b.txt'), 'utf8'), /@@UNSLOP_PROBE_DONE@@ .*"fps":144/);
  } finally {
    t.cleanup();
  }
});

// ---------------------------------------------------------------------------
// the command

test('the command prints what failed, why, and where to look, and exits 1', { skip: !posix }, async () => {
  const t = setup();
  try {
    const r = await runCli(['probe', t.project, '--binary', t.engine.path, '--no-color']);
    assert.equal(r.code, 1, r.err);
    assert.match(r.out, /^Played res:\/\/main\.tscn in Godot 4\.2\.2 for 3 s of game time, holding move_right from 0 to 2 s\./);
    assert.match(r.out, /FAIL  Main\/Enemy  enemy_bad\.gd\n\s+frame rate \(30 fps against 144 fps\): covers 180 and 864 px; 684 px apart at 3 s, 78% of the\s+distance/);
    assert.match(r.out, /likely cause: enemy_bad\.gd:4 D001/);
    assert.match(r.out, /FAIL  Main\/Walker  walker_bad\.gd\n\s+physics rate \(30 ticks\/s against 120 ticks\/s\)/);
    assert.match(r.out, /likely cause: walker_bad\.gd:6 D002/);
    assert.match(r.out, /FAIL  Main\/Cam  cam\.gd[\s\S]*cam\.gd:6 D003/);
    assert.match(r.out, /FAIL  bullet\.gd nodes  3 at 30 fps, 14 at 144 fps[\s\S]*spawner_bad\.gd:7 D005/);
    assert.match(r.out, /AGREE  2 nodes: Good, Player  \(largest difference 0%\)/);
    assert.match(r.out, /PARTLY 5 nodes could be compared at one rate only.*Bullet1/s);
    assert.match(r.out, /STILL  1 node did not move: Spawner/);
    assert.match(r.out, /played the same way, so the differences come from the rates/);
    assert.match(r.out, /unslop-godot probe · 4 differ · 2 agree · 5 partly · 1 still · 5 engine runs · \d+ s\n$/);
    assert.ok(r.out.split('\n').length < 40, 'a report fits on a screen');
  } finally {
    t.cleanup();
  }
});

test('--json is the same document the other commands print, with the probe\'s part added', { skip: !posix }, async () => {
  const t = setup();
  try {
    const r = await runCli(['probe', t.project, '--binary', t.engine.path, '--json']);
    assert.equal(r.code, 1, r.err);
    const doc = JSON.parse(r.out);
    assert.equal(doc.tool, 'unslop-godot');
    assert.equal(doc.binary.version, '4.2.2');
    assert.deepEqual(doc.findings.map((f) => f.rule).sort(), ['D001', 'D002', 'D003', 'D005'].sort());
    const p = doc.probe;
    assert.equal(p.scene, 'res://main.tscn');
    assert.equal(p.complete, true);
    assert.deepEqual(p.input.actions, ACTIONS);
    assert.deepEqual(p.runs.map((x) => x.id), ['frame-a', 'frame-b', 'physics-a', 'physics-b', 'control']);
    const enemy = p.nodes.find((n) => n.path === '/root/Main/Enemy');
    assert.equal(enemy.verdict, 'fail');
    assert.equal(enemy.frame_rate.a.travelled, 180);
    assert.equal(enemy.frame_rate.b.label, '144 fps');
    assert.equal(enemy.physics_rate.verdict, 'ok');
    assert.deepEqual(enemy.suspects.map((s) => [s.rule, s.file, s.line]), [['D001', 'res://enemy_bad.gd', 4]]);
    assert.equal(p.populations[0].a.count, 3);
    assert.equal(p.populations[0].b.count, 14);
    assert.equal(p.summary.fail, 3);
    assert.ok(p.limits.length >= 3);
  } finally {
    t.cleanup();
  }
});

test('the exit code follows --fail-on: fail by default, warn when asked, never when told', { skip: !posix }, async () => {
  const slip = { path: '/root/Main/Slip', class: 'Node2D', script: 'res://good_delta.gd', start: [0, 0], model: 'warp', speed: 100, warp: 0.05 };
  const t = setup({ world: { nodes: [...CALM.nodes, slip] } });
  try {
    const run = (...args) => runCli(['probe', t.project, '--binary', t.engine.path, ...args]);
    const json = JSON.parse((await run('--json')).out);
    assert.equal(json.probe.nodes.find((n) => n.path.endsWith('Slip')).verdict, 'warn');
    assert.equal((await run()).code, 0, 'a warning does not fail the run by default');
    assert.equal((await run('--fail-on', 'warn')).code, 1);
    assert.equal((await run('--fail-on', 'never')).code, 0);
    const bad = await run('--fail-on', 'sometimes');
    assert.equal(bad.code, 2);
    assert.match(bad.err, /--fail-on takes fail, warn, never, not "sometimes"/);
  } finally {
    t.cleanup();
  }
  const broken = setup();
  try {
    assert.equal((await runCli(['probe', broken.project, '--binary', broken.engine.path, '--fail-on', 'never'])).code, 0);
    assert.equal((await runCli(['probe', broken.project, '--binary', broken.engine.path])).code, 1);
  } finally {
    broken.cleanup();
  }
});

test('the report says what the probe found, and says so when the files changed after it ran', { skip: !posix }, () => withState(async () => {
  const t = setup();
  try {
    const played = await runCli(['probe', t.project, '--binary', t.engine.path, '--no-color']);
    assert.equal(played.code, 1, played.err);
    const report = await runCli(['report', t.project, '--keep', '--no-color']);
    assert.ok(!/were not in the first scan/.test(report.out), 'the probe began the session with a full scan, so the findings are not called new');
    assert.match(report.out, /frame-rate probe of main\.tscn: \d+ moving nodes, 4 that differ: fail(?! \(out of date)/);
    writeFileSync(join(t.project, 'enemy_bad.gd'), `${readFileSync(join(t.project, 'enemy_bad.gd'), 'utf8')}\n# edited after the probe\n`);
    const later = await runCli(['report', t.project, '--keep', '--no-color']);
    assert.match(later.out, /frame-rate probe of main\.tscn: \d+ moving nodes, 4 that differ: fail \(out of date: the files changed after it ran\)/);
  } finally {
    t.cleanup();
  }
}));

test('the first probe in a project says once that it keeps a note, and not when asked for JSON', { skip: !posix }, () => withState(async () => {
  const t = setup();
  try {
    const json = await runCli(['probe', t.project, '--binary', t.engine.path, '--json']);
    assert.equal(json.err, '', 'a document on standard output is not followed by a note on standard error');
    rmSync(join(t.project, '.unslop'), { recursive: true, force: true });
    const first = await runCli(['probe', t.project, '--binary', t.engine.path, '--no-color']);
    assert.equal(first.err, `Kept a note of this run in .unslop/state.json (git ignores it), so \`${invocation()} report ${t.project}\` can say what a fix changed. UNSLOP_NO_STATE=1 stops it.\n`);
    assert.equal((await runCli(['probe', t.project, '--binary', t.engine.path, '--no-color'])).err, '', 'the file is there now');
  } finally {
    t.cleanup();
  }
}));

test('a probe where nothing moved leaves nothing in the report', { skip: !posix }, async () => {
  const idle = { nodes: [{ path: '/root/Main/Idle', class: 'Node2D', script: 'res://good_delta.gd', start: [1, 1], model: 'still' }] };
  const t = setup({ world: idle });
  try {
    const played = await runCli(['probe', t.project, '--binary', t.engine.path, '--no-color']);
    assert.equal(played.code, 0, played.err);
    const report = await runCli(['report', t.project, '--keep', '--no-color']);
    assert.ok(!/frame-rate probe/.test(report.out));
  } finally {
    t.cleanup();
  }
});

test('the command refuses what it cannot do, in plain words, before any engine starts', { skip: !posix }, async () => {
  const t = setup();
  try {
    const run = (...args) => runCli(['probe', t.project, '--binary', t.engine.path, ...args]);
    for (const [args, message] of [
      [['--seconds', '0'], /--seconds takes a number from 1 to 30/],
      [['--fps', '30'], /--fps takes two numbers, for example --fps 30,144/],
      [['--fps', '30,30'], /--fps needs two different numbers, not 30 twice/],
      [['--fps', '30,abc'], /--fps takes whole numbers from 5 to 500, not "abc"/],
      [['--ticks', '30,2000'], /--ticks takes whole numbers from 5 to 1000/],
      [['--timeout', '1'], /--timeout takes a number of seconds \(at least 5\)/],
      [['--scene', 'res://nope.tscn'], /not a scene of this project/],
      [['--actions', 'fly:0-1'], /no input action called "fly"/],
    ]) {
      const r = await run(...args);
      assert.equal(r.code, 2, args.join(' '));
      assert.match(r.err, message, args.join(' '));
      assert.equal(r.out, '');
    }
    assert.equal(t.asked().length, 0, 'no engine was started');
    const none = await runCli(['probe', t.project, '--binary', join(t.dir, 'missing')]);
    assert.equal(none.code, 2);
    assert.match(none.err, /No Godot binary was found/);
  } finally {
    t.cleanup();
  }
});

test('a Godot 3 project is turned away', { skip: !posix }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-probe-g3-'));
  try {
    writeFileSync(join(dir, 'project.godot'), 'config_version=4\n\n[application]\nconfig/name="old"\nrun/main_scene="res://main.tscn"\n');
    writeFileSync(join(dir, 'main.tscn'), '[gd_scene format=2]\n\n[node name="Main" type="Node2D"]\n');
    const engine = fakeProbeEngine(dir);
    const r = await runCli(['probe', dir, '--binary', engine.path]);
    assert.equal(r.code, 2);
    assert.match(r.err, /Godot 3 project/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('help lists the command and its options', async () => {
  const r = await runCli(['--help']);
  assert.match(r.out, /probe \[path\]\s+Play a scene under two frame and tick rates/);
  for (const flag of ['--scene', '--seconds', '--fps', '--ticks', '--actions', '--track', '--raw']) assert.match(r.out, new RegExp(`${flag} `));
});

// ---------------------------------------------------------------------------
// with a real engine: UNSLOP_ENGINE_TESTS=1 node --test tests/probe.test.mjs

test('with a real engine the planted lab gives the verdicts the stored runs give', { skip: !posix || !process.env.UNSLOP_ENGINE_TESTS, timeout: 600_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-probe-real-'));
  try {
    const raw = join(dir, 'raw');
    mkdirSync(raw);
    const r = await runCli(['probe', LAB, '--json', '--raw', raw, ...(process.env.UNSLOP_ENGINE_TESTS === '1' ? [] : ['--binary', process.env.UNSLOP_ENGINE_TESTS])]);
    assert.equal(r.code, 1, r.err);
    const nodes = Object.fromEntries(JSON.parse(r.out).probe.nodes.map((n) => [n.path.split('/').pop(), n.verdict]));
    assert.deepEqual({ Enemy: nodes.Enemy, Walker: nodes.Walker, Cam: nodes.Cam, Good: nodes.Good, Player: nodes.Player, Spawner: nodes.Spawner }, { Enemy: 'fail', Walker: 'fail', Cam: 'fail', Good: 'ok', Player: 'ok', Spawner: 'still' });
    for (const id of IDS) assert.deepEqual(compare.parseRun(readFileSync(join(raw, `${id}.txt`), 'utf8')).samples, real[id].samples, id);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('with a real engine a 3D scene is followed in three dimensions: a turn that depends on the frame rate fails, a move that does not stays ok', { skip: !posix || !process.env.UNSLOP_ENGINE_TESTS, timeout: 600_000 }, async () => {
  const r = await runCli(['probe', LAB, '--scene', 'three_d.tscn', '--json', ...(process.env.UNSLOP_ENGINE_TESTS === '1' ? [] : ['--binary', process.env.UNSLOP_ENGINE_TESTS])]);
  assert.equal(r.code, 1, r.err);
  const nodes = Object.fromEntries(JSON.parse(r.out).probe.nodes.map((n) => [n.path.split('/').pop(), n]));
  assert.deepEqual(Object.fromEntries(Object.entries(nodes).map(([name, n]) => [name, n.verdict])), { Spinner: 'fail', Mover: 'ok', Wobble: 'ok', Camera3D: 'still' });
  const turn = nodes.Spinner.frame_rate;
  assert.equal(turn.what, 'rotation');
  assert.ok(Math.abs(turn.a.turned - 4.5) < 0.01 && Math.abs(turn.b.turned - 21.6) < 0.01, `turned ${turn.a.turned} and ${turn.b.turned} radians`);
  assert.equal(nodes.Spinner.physics_rate.verdict, 'ok', 'a turn made in _process does not care about the tick rate');
  assert.equal(nodes.Mover.frame_rate.a.travelled, 15);
  assert.equal(nodes.Mover.physics_rate.b.travelled, 15);
  assert.deepEqual(nodes.Spinner.suspects.map((x) => x.rule), ['D001']);
});
