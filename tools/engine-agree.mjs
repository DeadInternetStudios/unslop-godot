#!/usr/bin/env node
// Does the real engine agree with a rule's fixtures?
//
// A fixture is the author's claim: "Godot rejects exactly these lines" (bad*) or "Godot
// accepts all of this" (good*). This tool checks the claim against the engine, so a fixture
// is measured and not believed. It runs every single-file `.gd` fixture of a rule through
// the oracle (a throw-away copy of a stub project, safe flags, a home of its own) on each
// engine named, and compares:
//
//   bad*   the lines that carry the rule's marker must be the lines where the engine
//          printed a matching error (a line marked but accepted is a false positive in the
//          making; a line rejected but unmarked is a gap in the fixture)
//   good*  the engine must print nothing at all
//   *.fixed*.gd  what the fixer makes of a bad fixture: the engine must no longer print
//          the rule's error, except on the lines that still carry the rule's marker (a fix
//          that only offers advice leaves those, and the engine must still reject them)
//
//   node tools/engine-agree.mjs T001 [--godot 4.2,4.7] [--list]
//
// A bad fixture whose problem only shows when the code runs (a call on an untyped variable
// fails on the first call, not on load) says `#! engine: runtime` and is not compared here;
// the good and fixed files still are. A fixture about a name the engine had before some version
// and has now (a member that came with 4.3 is free to declare in 4.2) says `#! engine: until 4.2`
// and runs only on engines of that minor or older.
//
// `--godot` takes version prefixes of binaries that `unslop-godot version` would find;
// the default is every one found. Fixtures are written to load on 4.2 and newer, except
// one that says `#! godot 4.4` or later: that one runs only on engines of that minor and up.

import { mkdirSync, mkdtempSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lib } from '../tests/helpers.mjs';
import { loadFixture } from '../tests/harness.mjs';

const { askEngine, findGodotBinaries } = await lib('engine/oracle.mjs');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Which engine messages count as "this rule's problem". Anything else the engine says is noise to the rule. */
const MATCHERS = {
  T001: /Cannot infer the type of|inferred from a Variant value/,
  A002: /Too (?:few|many) arguments/,
  T009: /redefined \(original in native class|already exists in parent class/,
  T019: /overrides a method from native class/,
  T027: /hides a (?:native class|built-in type|global script class|autoload singleton)/,
  V017: /Could not find base class/,
};

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const wanted = (flag('--godot') ?? '').split(',').filter(Boolean);
const list = args.includes('--list');
const rule = args.find((a) => /^[A-Z]\d{3}$/.test(a));
if (!rule) {
  console.error('usage: node tools/engine-agree.mjs <RULE> [--godot 4.2,4.7]');
  process.exit(2);
}

const minorOf = (v) => Number(/^\d+\.(\d+)/.exec(v)?.[1] ?? 0);
const dir = join(ROOT, 'tests', 'fixtures', 'rules', rule);
const fixtures = readdirSync(dir)
  .filter((n) => /^(bad|good)[-\w.]*\.gd$/.test(n))
  .map((n) => loadFixture(join(dir, n)));
if (!fixtures.length) {
  console.error(`no single-file fixtures for ${rule}`);
  process.exit(2);
}

const found = findGodotBinaries({});
const engines = (wanted.length ? wanted.flatMap((w) => found.filter((b) => b.version.startsWith(w))) : found)
  .sort((a, b) => minorOf(a.version) - minorOf(b.version));
if (!engines.length) {
  console.error('no Godot binary found for', wanted.join(', ') || 'any version');
  process.exit(2);
}
if (list) {
  for (const e of engines) console.log(e.full);
  process.exit(0);
}

const matcher = MATCHERS[rule] ?? /./;
let failed = false;
for (const engine of engines) {
  const until = (f) => { const m = /^#!\s*engine:\s*until\s+\d+\.(\d+)/m.exec(f.files[f.name]); return m ? Number(m[1]) : Infinity; };
  const runnable = fixtures.filter((f) => minorOf(engine.version) >= Math.max(2, minorOf(f.godot) > 3 ? minorOf(f.godot) : 2) && minorOf(engine.version) <= until(f));
  const root = mkdtempSync(join(tmpdir(), 'unslop-godot-agree-'));
  try {
    writeFileSync(join(root, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="agree"\n');
    for (const f of runnable) {
      for (const [rel, text] of Object.entries(f.files)) {
        if (rel === 'project.godot') continue;
        const abs = join(root, rel);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, text);
      }
    }
    const names = runnable.map((f) => f.name);
    const result = await askEngine(root, names, { godot: engine.path, timeoutMs: 180_000 });
    if (result.crashed || result.timedOut || result.refused || !result.finished) {
      console.log(`${engine.version}: the engine run did not finish (crashed ${result.crashed}, timed out ${result.timedOut}); nothing was compared`);
      if (result.raw) console.log(result.raw.split('\n').slice(-30).join('\n'));
      failed = true;
      break;
    }
    let problems = 0;
    for (const f of runnable) {
      const engineLines = new Map();
      for (const e of result.errors.filter((x) => x.file === f.name)) {
        if (!engineLines.has(e.line)) engineLines.set(e.line, []);
        engineLines.get(e.line).push(e.message);
      }
      const rejected = new Set([...engineLines].filter(([, msgs]) => msgs.some((m) => matcher.test(m))).map(([line]) => line));
      const marked = new Set(f.expected.filter((m) => m.id === rule).map((m) => m.line));
      const kind = /\.fixed[-\w]*\.gd$/.test(f.name) ? 'fixed' : f.name.startsWith('bad') ? 'bad' : 'good';
      const notes = [];
      if (kind === 'fixed') {
        for (const line of rejected) if (!marked.has(line)) notes.push(`line ${line} is still rejected after the fix: ${engineLines.get(line)[0]}`);
        for (const line of marked) if (!rejected.has(line)) notes.push(`line ${line} still carries a ${rule} marker after the fix but the engine accepts it`);
      } else if (kind === 'bad') {
        const runtimeOnly = /^#!\s*engine:\s*runtime/m.test(f.files[f.name]);
        if (!runtimeOnly) for (const line of marked) if (!rejected.has(line)) notes.push(`line ${line} is marked ${rule} but the engine accepts it${engineLines.has(line) ? ` (it says: ${engineLines.get(line)[0]})` : ''}`);
        for (const line of rejected) if (!marked.has(line)) notes.push(`line ${line} is rejected by the engine but not marked`);
      } else {
        for (const [line, msgs] of engineLines) notes.push(`line ${line}: the engine rejects it: ${msgs[0]}`);
        if (result.unloaded.includes(f.name) && !engineLines.size) notes.push('the engine could not load it');
      }
      // errors on other lines of a bad file are not this rule's business, but say so when they hide a marked line
      problems += notes.length;
      if (notes.length) {
        console.log(`${engine.version}  ${f.name}`);
        for (const n of notes) console.log(`    ${n}`);
      }
    }
    console.log(`${engine.version}: ${runnable.length} fixture(s) compared${runnable.length < fixtures.length ? ` (${fixtures.length - runnable.length} need a newer engine)` : ''}, ${problems ? `${problems} disagreement(s)` : 'the engine agrees'}`);
    if (problems) failed = true;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
process.exit(failed ? 1 : 0);
