#!/usr/bin/env node
// What does each engine say while a game runs, and does the decoder know what it means?
//
// tests/fixtures/runtime-messages.mjs has one small script for each message the decoder explains
// (skills/unslop-godot/scripts/lib/decode/catalog.mjs). This runs them all on each engine, one engine
// after the other, and compares what the engine said with the record in tests/fixtures/runtime-said.json
// and what the decoder makes of it with what the fixture expects.
//
//   node tools/runtime-messages.mjs [--godot 4.2,4.7] [--write]    run, compare, optionally update the record
//   node tools/runtime-messages.mjs --table                        print the tables of docs/runtime-messages.md
//
// `--godot` takes version prefixes of the binaries `unslop-godot version` finds; the default is every
// one found. The first engine that crashes ends the run, and nothing is retried.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findGodotBinaries } from '../skills/unslop-godot/scripts/lib/engine/oracle.mjs';
import { CASES, EXIT_CASE, expectedKinds } from '../tests/fixtures/runtime-messages.mjs';
import { differenceTable, kindsOfLines, kindTable } from './lib/runtime-table.mjs';
import { minorOf, runRuntimeCases } from './lib/runtime-run.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RECORD = join(ROOT, 'tests', 'fixtures', 'runtime-said.json');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const wanted = (flag('--godot') ?? '').split(',').filter(Boolean);
const write = args.includes('--write');
const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : { engines: {}, said: {} };

if (args.includes('--table')) {
  console.log(`${kindTable(record)}\n\n${differenceTable(record)}`);
  process.exit(0);
}

const found = findGodotBinaries({}).filter((b) => !wanted.length || wanted.some((w) => b.version.startsWith(w)));
if (!found.length) {
  console.error('No Godot binary matches. `unslop-godot version` lists the ones it can find.');
  process.exit(2);
}
found.sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }));

const all = [...CASES, EXIT_CASE];
for (const engine of found) {
  const minor = minorOf(engine.version);
  const label = engine.channel && engine.channel !== 'stable' ? `${engine.version}-${engine.channel}` : engine.version;
  const run = await runRuntimeCases(engine.path);
  if (!run.finished) {
    console.error(`${label}: the engine did not finish (${run.why}), so this run ends here.`);
    process.exitCode = 1;
    break;
  }
  let changed = 0;
  let wrong = 0;
  for (const c of all) {
    const said = run.said.get(c.id) ?? [];
    const before = record.said[c.id]?.[minor];
    if (before && before.join('\n') !== said.join('\n') && c.id !== EXIT_CASE.id) {
      changed += 1;
      console.log(`${label} ${c.id}: the record says\n    ${before.join('\n    ') || '(nothing)'}\n  and the engine now says\n    ${said.join('\n    ') || '(nothing)'}`);
    }
    const kinds = [...new Set(kindsOfLines(said, minor).map((k) => k ?? '(not explained)'))].sort();
    const want = expectedKinds(c, minor);
    if (kinds.join() !== want.join()) {
      wrong += 1;
      console.log(`${label} ${c.id}: the decoder reads ${kinds.join(', ') || 'nothing'}; the fixture expects ${want.join(', ') || 'nothing'}`);
    }
    if (write) {
      (record.said[c.id] ??= {})[minor] = said;
    }
  }
  if (write) record.engines[minor] = label;
  console.log(`${label}: ${all.length} cases, ${changed} differ from the record, ${wrong} decode to other kinds than the fixture expects`);
  if (changed || wrong) process.exitCode = 1;
}

if (write) {
  const ordered = { engines: Object.fromEntries(Object.entries(record.engines).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))), said: {} };
  for (const c of all) {
    if (record.said[c.id]) ordered.said[c.id] = Object.fromEntries(Object.entries(record.said[c.id]).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })));
  }
  writeFileSync(RECORD, `${JSON.stringify(ordered, null, 2)}\n`);
  console.log(`wrote ${RECORD}`);
}
