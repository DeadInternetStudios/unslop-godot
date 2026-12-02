// What an engine prints while a game runs, and what the decoder makes of it.
//
// The cases are in tests/fixtures/runtime-messages.mjs and what five engines printed is in
// tests/fixtures/runtime-said.json. tests/decode.test.mjs holds the decoder to that record without an
// engine. This one runs the cases again on the engine you name:
//
//   UNSLOP_ENGINE_TESTS=/path/to/Godot node --test tests/runtime-messages.test.mjs
//
// It starts the engine once, through runGodot (headless, no sound, no XR, its own home folder). A crash
// ends it, and nothing is retried.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { minorOf, runRuntimeCases } from '../tools/lib/runtime-run.mjs';
import { CASES, EXIT_CASE, expectedKinds } from './fixtures/runtime-messages.mjs';
import { lib, ROOT } from './helpers.mjs';

const posix = process.platform !== 'win32';
await lib('rules/index.mjs');
const { decodeText } = await lib('decode/index.mjs');
const { Facts } = await lib('facts.mjs');
const { findGodotBinaries, resetEngineHealth } = await lib('engine/oracle.mjs');
for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key];

const record = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'runtime-said.json'), 'utf8'));

test('with a real engine each case prints what the record says, and the decoder reads it as the fixture expects', { skip: !posix || !process.env.UNSLOP_ENGINE_TESTS || process.env.UNSLOP_ENGINE_TESTS === '1', timeout: 300_000 }, async () => {
  const binary = process.env.UNSLOP_ENGINE_TESTS;
  const engine = findGodotBinaries({ explicit: binary, search: false })[0];
  assert.ok(engine, `${binary} is not a Godot binary`);
  const minor = minorOf(engine.version);
  const label = engine.channel && engine.channel !== 'stable' ? `${engine.version}-${engine.channel}` : engine.version;
  const facts = Facts.load({ target: minor });
  resetEngineHealth();
  const run = await runRuntimeCases(engine.path);
  assert.ok(run.finished, `the engine did not finish: ${run.why}`);
  // The record is for the very engine that ran only when its label is this one: another patch version may word things differently.
  const same = record.engines[minor] === label;
  for (const c of [...CASES, EXIT_CASE]) {
    const said = run.said.get(c.id) ?? [];
    const result = decodeText(said.join('\n'), { facts });
    assert.deepEqual(result.unmatched, [], `${label}, ${c.id}: ${result.unmatched.map((u) => u.message).join(' | ')}`);
    assert.deepEqual([...new Set(result.messages.map((m) => m.kind))].sort(), expectedKinds(c, minor), `${label}, ${c.id}: ${said.join(' | ')}`);
    // The lines at quit name numbers of what was left over, which depend on the machine's load.
    if (same && c.id !== EXIT_CASE.id) assert.deepEqual(said, record.said[c.id][minor], `${label}, ${c.id}`);
  }
});
