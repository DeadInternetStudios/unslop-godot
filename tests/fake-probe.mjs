// A stand-in for the Godot executable that plays the planted scene of tests/fixtures/probe/lab
// from a small model of it, so the probe can be tested end to end without an engine. It answers
// what the real run answers: the same arguments in, the same sentinel lines out, the same
// numbers the real engine printed for the lab (see tests/fixtures/probe/runs). POSIX only.
//
// The model, per node:
//   frame   moves `step` every frame            (position.x += 2)
//   second  moves `speed` per second            (position.x += 120 * delta)
//   tick    moves speed * delta * delta per tick, so speed * t / ticks   (velocity = speed * delta)
//   held    moves at `speed` while the action is held, until `to`
//   follow  moves a share `weight` of the way to the held node every frame   (lerp(a, b, 0.1))
//   warp    like second, but `warp` faster at 144 fps than at any other rate (a small, steady difference)
//   warp    like second, but `warp` faster at 144 fps than at any other rate (a small, steady difference)
//   still   does not move
// `spawn`: a node of another script is added under `parent` every `every` frames; the run labelled
// `noisyLabel` spawns every `noisyEvery` frames instead, as a scene that is not the same twice would.
// `crashOn` / `hangOn` name a frame rate whose runs crash or never finish; `hangOnLabel` does the same
// for the run with that label (the repeated run is labelled "control").

import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const LAB_WORLD = {
  nodes: [
    { path: '/root/Main/Enemy', class: 'Node2D', script: 'res://enemy_bad.gd', start: [100, 50], model: 'frame', step: [2, 0] },
    { path: '/root/Main/Good', class: 'Node2D', script: 'res://good_delta.gd', start: [100, 80], model: 'second', speed: [120, 0] },
    { path: '/root/Main/Walker', class: 'CharacterBody2D', script: 'res://walker_bad.gd', start: [100, 110], model: 'tick', speed: 120 },
    { path: '/root/Main/Player', class: 'CharacterBody2D', script: 'res://player.gd', start: [100, 140], model: 'held', speed: 200 },
    { path: '/root/Main/Cam', class: 'Camera2D', script: 'res://cam.gd', start: [100, 140], model: 'follow', target: '/root/Main/Player', weight: 0.06 },
    { path: '/root/Main/Spawner', class: 'Node2D', script: 'res://spawner_bad.gd', start: [100, 200], model: 'still' },
  ],
  spawn: { parent: '/root/Main/Spawner', every: 30, class: 'Node2D', script: 'res://bullet.gd', speed: 120, name: 'Bullet' },
};

const ENGINE = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const [world, log] = [process.env.FAKE_WORLD, process.env.FAKE_LOG];
const argv = process.argv.slice(2);
if (argv.includes('--version')) { console.log('4.2.2.stable.official.deadbeef'); process.exit(0); }
const after = (flag) => argv[argv.indexOf(flag) + 1];
const root = after('--path');
const model = JSON.parse(fs.readFileSync(world, 'utf8'));
const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return null; } };
fs.appendFileSync(log, JSON.stringify({ argv, cwd: process.cwd(), root, override: read('override.cfg'), probeScript: read('unslop_probe_autoload.gd') !== null, files: fs.readdirSync(root).sort() }) + '\n');
if (argv.includes('--import')) process.exit(0);

const fps = Number(after('--fixed-fps'));
const user = Object.fromEntries(argv.slice(argv.indexOf('--') + 1).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]));
const frames = Number(user.frames);
const stepFrames = Number(user.step_frames);
const ticks = Number((/physics_ticks_per_second=(\d+)/.exec(read('override.cfg') ?? '') ?? [])[1] ?? 60);
if (model.crashOn === fps) { console.log('handle_crash: Program crashed with signal 11'); process.exit(1); }
if (model.hangOn === fps) { setTimeout(() => {}, 120000); return; }
if (model.hangOnLabel && model.hangOnLabel === user.label) { setTimeout(() => {}, 120000); return; }
const every = model.spawn ? (model.spawn.noisyLabel && model.spawn.noisyLabel === user.label ? model.spawn.noisyEvery : model.spawn.every) : 0;
const [action, from, to] = (user.actions ?? '').split(',')[0].split(/[:-]/);
const holdTo = Number(to ?? 0);
const held = (t) => Math.min(t, holdTo);
const add = (p, q, k = 1) => p.map((v, i) => Math.round((v + q[i] * k) * 1000) / 1000);
const where = (n, f, memo) => {
  const t = f / fps;
  if (n.model === 'frame') return add(n.start, n.step, f);
  if (n.model === 'second') return add(n.start, n.speed, t);
  if (n.model === 'warp') return add(n.start, [n.speed * (fps === 144 ? 1 + n.warp : 1), 0], t);
  if (n.model === 'warp') return add(n.start, [n.speed * (fps === 144 ? 1 + n.warp : 1), 0], t);
  if (n.model === 'tick') return add(n.start, [n.speed / ticks, 0], t);
  if (n.model === 'held') return add(n.start, [n.speed, 0], held(t));
  if (n.model === 'follow') return memo[f];
  return n.start;
};
const lerpTrack = (n) => {
  const target = model.nodes.find((x) => x.path === n.target);
  const memo = [n.start];
  let cur = n.start;
  for (let f = 1; f <= frames; f++) {
    const goal = where(target, f, []);
    cur = cur.map((v, i) => v + (goal[i] - v) * n.weight);
    memo.push(cur.map((v) => Math.round(v * 1000) / 1000));
  }
  return memo;
};
const memos = new Map(model.nodes.filter((n) => n.model === 'follow').map((n) => [n.path, lerpTrack(n)]));
const sampleAt = (f) => {
  const nodes = {};
  for (const n of model.nodes) nodes[n.path] = { class: n.class, script: n.script, p: where(n, f, memos.get(n.path) ?? []), r: 0 };
  if (model.spawn) {
    const sp = model.spawn;
    const parent = model.nodes.find((x) => x.path === sp.parent);
    for (let k = 1; k * every <= f; k++) {
      nodes[sp.parent + '/' + sp.name + k] = { class: sp.class, script: sp.script, p: add(parent.start, [sp.speed, 0], (f - k * every) / fps), r: 0 };
    }
  }
  return { t: Math.round((f / fps) * 10000) / 10000, frame: f, tick: Math.floor((f / fps) * ticks) + 1, nodes };
};
console.log('Godot Engine v4.2.2.stable.official.deadbeef - https://godotengine.org');
for (let f = 0; f <= frames; f++) {
  if (f === 0 || f % stepFrames === 0 || f === frames) console.log('@@UNSLOP_PROBE@@ ' + JSON.stringify(sampleAt(f)));
}
const spawned = model.spawn ? Math.floor(frames / every) : 0;
console.log('@@UNSLOP_PROBE_DONE@@ ' + JSON.stringify({ label: user.label, fps, ticks, frames, delta_min: 0.9 / fps, delta_max: 1.2 / fps, tracked: model.nodes.length + spawned, godot: '4.2.2' }));
`;

/** Writes the stand-in into `dir`; the planted world and the log of what it was asked live next to it. */
export function fakeProbeEngine(dir, world = LAB_WORLD) {
  const script = join(dir, 'godot');
  writeFileSync(script, ENGINE);
  chmodSync(script, 0o755);
  const worldFile = join(dir, 'world.json');
  const logFile = join(dir, 'asked.jsonl');
  writeFileSync(worldFile, JSON.stringify(world));
  writeFileSync(logFile, '');
  return { path: script, env: { FAKE_WORLD: worldFile, FAKE_LOG: logFile }, world: worldFile, log: logFile };
}
