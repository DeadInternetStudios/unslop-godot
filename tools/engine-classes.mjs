#!/usr/bin/env node
// Do the facts list the classes a real engine has?
//
// The facts come from the class reference of each Godot tag. This asks each engine binary which
// classes it registers (tools/probes/class-list.gd, nothing is instantiated) and puts the answer
// next to the facts for that binary's own version.
//
//   node tools/engine-classes.mjs [--godot 4.2,4.7] [--json]
//
// `--godot` takes version prefixes of the binaries `unslop-godot version` finds; the default is every
// one found. The engines run one after the other in an empty project of their own, with the safe
// flags and a home of their own, and the first crash ends the run. Exit 1 when a documented class is
// missing from an engine or an engine has an undocumented class this repository does not list
// (tools/lib/class-compare.mjs), and when an engine did not finish.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lib } from '../tests/helpers.mjs';
import { compareClasses, parseClassList } from './lib/class-compare.mjs';

const { findGodotBinaries, makeEmptyProject, plain, runGodot } = await lib('engine/oracle.mjs');
const { Facts } = await lib('facts.mjs');

const PROBE = resolve(dirname(fileURLToPath(import.meta.url)), 'probes', 'class-list.gd');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const wanted = (flag('--godot') ?? '').split(',').filter(Boolean);
const json = args.includes('--json');

const found = findGodotBinaries({}).filter((b) => !wanted.length || wanted.some((w) => b.version.startsWith(w)));
if (!found.length) {
  console.error('No Godot binary matches. `unslop-godot version` lists the ones it can find.');
  process.exit(2);
}
found.sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }));

const results = [];
const project = makeEmptyProject('classes');
try {
  writeFileSync(join(project.root, 'probe.gd'), readFileSync(PROBE));
  for (const engine of found) {
    const run = await runGodot(engine.path, ['--path', project.root, '--script', 'res://probe.gd'], { cwd: project.root, timeoutMs: 90_000 });
    const classes = parseClassList(plain(run.out));
    if (run.crashed || run.timedOut || run.refused || !classes.size) {
      console.error(`${engine.version}: no class list (${run.crashed ? 'crashed' : run.timedOut ? 'timed out' : run.refused ? 'not started' : `exit ${run.code}`}), so this run ends here.`);
      process.exitCode = 1;
      break;
    }
    results.push({ version: engine.version, ...compareClasses(classes, Facts.load({ target: engine.version })) });
  }
} finally {
  project.cleanup();
}

if (json) {
  console.log(JSON.stringify(results, null, 2));
} else {
  for (const r of results) {
    console.log(`${r.version}: the engine registers ${r.engine} classes and the facts list ${r.facts}${r.beyond ? ' (the facts end before this version)' : ''}`);
    console.log(`  only in the engine (${r.onlyEngine.length}): ${r.onlyEngine.join(' ') || '-'}`);
    console.log(`  only in the facts (${r.onlyFacts.length}): ${r.onlyFacts.join(' ') || '-'}`);
    console.log(`  documented and missing from the engine: ${r.missing.join(' ') || 'none'}`);
    console.log(`  in the engine, undocumented, and not in the known list: ${r.beyond ? 'not judged, the facts end earlier' : r.extra.join(' ') || 'none'}`);
  }
}
if (results.some((r) => r.missing.length || r.extra.length)) process.exitCode = 1;
