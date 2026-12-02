#!/usr/bin/env node
// What does each engine print for the messages the check knows by their text?
//
// tests/fixtures/engine-messages.mjs has one small file for each row of the message table in
// docs/phase0.md section 3g. This writes them into a project of its own and has each engine load it
// (askEngine, with --deep so a scene is built too: a throw-away copy, the safe flags, a home of its own), then prints what each engine
// said, which rule the check gives that text and the line the engine names. Engines that
// printed the same thing are grouped.
//
//   node tools/engine-messages.mjs [--godot 4.2,4.7] [--json]
//
// `--godot` takes version prefixes of the binaries `unslop-godot version` finds; the default is every
// one found. The engines run one after the other, and the first crash ends the run.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lib } from '../tests/helpers.mjs';
import { CASES, PROJECT_FILES, PROJECT_GODOT } from '../tests/fixtures/engine-messages.mjs';

await lib('rules/index.mjs');
const { askEngine, findGodotBinaries } = await lib('engine/oracle.mjs');
const { classifyMessage } = await lib('engine/messages.mjs');
const { Facts } = await lib('facts.mjs');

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

const dir = mkdtempSync(join(tmpdir(), 'unslop-messages-'));
const answers = [];
try {
  writeFileSync(join(dir, 'project.godot'), PROJECT_GODOT);
  for (const [file, text] of Object.entries(PROJECT_FILES)) writeFileSync(join(dir, file), text);
  for (const c of CASES) {
    writeFileSync(join(dir, c.file), c.source);
    for (const [file, text] of Object.entries(c.also ?? {})) writeFileSync(join(dir, file), text);
  }
  for (const engine of found) {
    const asked = await askEngine(dir, CASES.map((c) => c.file), { godot: engine.path, deep: true });
    if (!asked.finished) {
      console.error(`${engine.version}: the engine did not finish (${asked.timedOut ? 'timed out' : asked.crashed ? 'crashed' : asked.refused ? 'not started' : 'stopped early'}), so this run ends here.`);
      process.exitCode = 1;
      break;
    }
    const facts = Facts.load({ target: engine.version });
    for (const c of CASES) {
      const said = [
        ...asked.errors.filter((e) => e.file === c.file).map((e) => ({ line: e.line, message: e.message })),
        ...asked.warnings.filter((e) => e.file === c.file).map((e) => ({ line: e.line, message: e.message })),
        ...asked.problems.filter((e) => e.file === c.file).map((e) => ({ line: null, message: e.message })),
        ...asked.suppressed.filter((e) => e.file === c.file).map((e) => ({ line: e.line, message: e.message, setAside: e.reason })),
      ];
      for (const s of said) answers.push({ case: c.id, version: engine.version, line: s.line, message: s.message, rule: classifyMessage(s.message, { facts }).rule, setAside: s.setAside ?? null });
      if (!said.length) answers.push({ case: c.id, version: engine.version, line: null, message: null, rule: null });
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (json) {
  console.log(JSON.stringify(answers, null, 2));
} else {
  for (const c of CASES) {
    console.log(`${c.id}  (${c.file}, expected rule ${c.rule ?? 'none'}${c.line ? `, line ${c.line}` : ''})`);
    const rows = answers.filter((a) => a.case === c.id);
    const groups = new Map();
    for (const a of rows) {
      const key = `${a.line ?? '-'}\u0000${a.message ?? ''}\u0000${a.rule ?? ''}`;
      (groups.get(key) ?? groups.set(key, []).get(key)).push(a.version);
    }
    for (const [key, versions] of groups) {
      const [line, message, rule] = key.split('\u0000');
      console.log(`  ${versions.join(', ')}: ${message ? `line ${line}: ${message} -> ${rule || 'no rule'}` : 'said nothing'}`);
    }
  }
}
