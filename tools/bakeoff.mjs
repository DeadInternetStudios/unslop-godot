#!/usr/bin/env node
// The bake-off of evals/PROTOCOL.md: the same helper on four broken Godot projects, with the skill and without it.
//
//   node tools/bakeoff.mjs baseline [--no-engine] [--json]       the scale: each project as given, and with the reference solution
//   node tools/bakeoff.mjs stage <dir> [--seed <n>] [--tasks a,b] [--arms skill-on]
//                                                                one folder for each run, in the order to run them
//   node tools/bakeoff.mjs score <dir> [--no-engine] [--json]    what each run left behind, and the decision rule's word
//
// The engine runs through the skill's own `check` and `probe`, one after the other, on copies. A run that is
// not finished is scored as it stands.

import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ARMS, baseline, loadTasks, score, stage, tables, verdict } from './lib/bakeoff.mjs';

const args = process.argv.slice(2);
const command = args.shift();
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const asJson = has('--json');
const engines = !has('--no-engine');
const seed = Number(flag('--seed') ?? 1);
const only = (flag('--tasks') ?? '').split(',').filter(Boolean);
const armsGiven = (flag('--arms') ?? '').split(',').filter(Boolean);
const unknownArm = armsGiven.find((a) => !ARMS.includes(a));
if (unknownArm) {
  console.error(`unknown arm "${unknownArm}": use ${ARMS.join(' or ')}`);
  process.exit(2);
}
const tasks = loadTasks().filter((t) => !only.length || only.includes(t.id));
const byTask = (rows) => [...rows].sort((a, b) => a.task.localeCompare(b.task) || String(a.arm ?? a.which).localeCompare(String(b.arm ?? b.which)));

if (command === 'baseline') {
  const rows = await baseline(tasks, { engines });
  console.log(asJson ? JSON.stringify(rows, null, 2) : tables(byTask(rows).map((r) => ({ ...r, arm: r.which === 'project' ? 'as given' : 'reference' })), tasks));
} else if (command === 'stage') {
  const dest = args[0] && resolve(args[0]);
  if (!dest) {
    console.error('usage: node tools/bakeoff.mjs stage <dir> [--seed <n>] [--tasks a,b] [--arms skill-on]');
    process.exit(2);
  }
  const manifest = stage(dest, { tasks, seed, ...(armsGiven.length && { arms: armsGiven }) });
  console.log(`Staged ${manifest.runs.length} runs in ${dest}, in this order:`);
  for (const run of manifest.runs) console.log(`  ${run.id}  ${run.task}  (Godot ${run.godot})`);
  console.log(`skill hash ${manifest.skillHash.slice(0, 12)}, commit ${manifest.commit?.slice(0, 10) ?? 'unknown'}`);
} else if (command === 'score') {
  const dest = args[0] && resolve(args[0]);
  if (!dest) {
    console.error('usage: node tools/bakeoff.mjs score <dir> [--no-engine] [--json]');
    process.exit(2);
  }
  const rows = await score(dest, { tasks: loadTasks(), engines });
  const decision = verdict(rows);
  writeFileSync(join(dest, 'results.json'), `${JSON.stringify({ rows, decision }, null, 2)}\n`);
  if (asJson) console.log(JSON.stringify({ rows, decision }, null, 2));
  else {
    console.log(tables(byTask(rows), loadTasks()));
    console.log(`\nClean tasks: skill-on ${decision.clean['skill-on']}, skill-off ${decision.clean['skill-off']}. The skill is ${decision.word}.`);
    if (decision.unmeasured.length) console.log(`Not measured: ${decision.unmeasured.join(', ')}.`);
  }
} else {
  console.error('usage: node tools/bakeoff.mjs baseline | stage <dir> | score <dir>');
  process.exit(2);
}
