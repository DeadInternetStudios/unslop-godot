#!/usr/bin/env node
// Run a probe: a GDScript file that extends SceneTree, prints what the engine does, and quits.
// The probes in tools/probes/ are where the claims in `why` texts and docs/phase0.md come from.
//
//   node tools/run-probe.mjs tools/probes/layer-order.gd [--godot 4.2] [--timeout 90] [--setting section/key=value] [--append file]
//
// `--setting` writes a project setting into the probe's project before it runs, for a measurement that
// depends on one: `--setting physics/3d/physics_engine=JoltPhysics3D`. Give it more than once for more settings.
// `--append <file>` adds the text of a file to project.godot, for a setting that takes more than one line
// (an input action, say). It is added after the `--setting` lines.
//
// The probe runs in an empty project in a temp folder, with the safe flags (no window, no sound,
// no XR) and a home of its own, like every engine run in this repo. `--godot` is a version
// prefix; the default is the first engine found. A probe that crashes the engine is not run again.

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { lib } from '../tests/helpers.mjs';

const { findGodotBinaries, makeEmptyProject, plain, runGodot } = await lib('engine/oracle.mjs');

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? null : args.splice(at, 2)[1];
};
const want = flag('--godot');
const seconds = Number(flag('--timeout') ?? 90);
const settings = [];
for (let value = flag('--setting'); value !== null; value = flag('--setting')) settings.push(value);
const appended = [];
for (let value = flag('--append'); value !== null; value = flag('--append')) appended.push(resolve(value));
const [file] = args;
if (!file || args.length > 1) {
  console.error('usage: node tools/run-probe.mjs <probe.gd> [--godot 4.2] [--timeout 90] [--setting section/key=value] [--append file]');
  process.exit(2);
}
const settingsText = (list) => {
  const bySection = new Map();
  for (const item of list) {
    const m = /^([a-z_]+)\/([^=]+)=(.*)$/.exec(item);
    if (!m) {
      console.error(`--setting wants section/key=value, got ${item}`);
      process.exit(2);
    }
    if (!bySection.has(m[1])) bySection.set(m[1], []);
    const value = /^(?:-?\d+(?:\.\d+)?|true|false)$/.test(m[3]) ? m[3] : `"${m[3].replace(/^"|"$/g, '')}"`;
    bySection.get(m[1]).push(`${m[2]}=${value}`);
  }
  return [...bySection].map(([section, lines]) => `\n[${section}]\n\n${lines.join('\n')}\n`).join('');
};

const found = findGodotBinaries({});
const engine = want ? found.find((b) => b.version.startsWith(want)) : found[0];
if (!engine) {
  console.error(want ? `no Godot ${want} found (found: ${found.map((b) => b.version).join(', ') || 'none'})` : 'no Godot binary found');
  process.exit(2);
}

const project = makeEmptyProject();
try {
  if (settings.length) appendFileSync(join(project.root, 'project.godot'), settingsText(settings));
  for (const extra of appended) appendFileSync(join(project.root, 'project.godot'), readFileSync(extra, 'utf8'));
  writeFileSync(join(project.root, 'probe.gd'), readFileSync(resolve(file)));
  const run = await runGodot(engine.path, ['--path', project.root, '--script', 'res://probe.gd'], { cwd: project.root, timeoutMs: seconds * 1000 });
  console.log(`# Godot ${engine.version}: exit ${run.code}${run.timedOut ? ', timed out' : ''}${run.crashed ? ', crashed' : ''}${run.refused ? ', refused' : ''}`);
  console.log(plain(run.out).trim());
  process.exitCode = run.code === 0 && !run.timedOut && !run.crashed ? 0 : 1;
} finally {
  project.cleanup();
}
