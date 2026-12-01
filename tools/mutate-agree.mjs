#!/usr/bin/env node
// Does T001 agree with the engine on real code, not only on fixtures?
//
// In a throw-away copy of each demo project, every untyped `var x = expr` that ends on its own line
// becomes `var x := expr`. The engine says which of those copies it refuses ("Cannot infer the type
// of ..." and "inferred from a Variant value"), and T001 says which lines it would report. The two
// lists are compared line by line: a line T001 reports and the engine accepts is a false positive,
// a line the engine refuses and T001 does not report is a miss.
//
//   node tools/mutate-agree.mjs <corpus folder> <engine version prefix, 4.2> [--only a/b,c/d] [--limit N] [--skip N]
//                               [--partial rows.jsonl] [--out summary.json]
//
// `--partial` appends one JSON row per finished project and skips the projects already in the file,
// so an interrupted run goes on where it stopped. One engine run at a time, each in a home of its own;
// the first crash ends the run. The corpus comes from `node tools/fetch-corpus.mjs`.

import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { lib } from '../tests/helpers.mjs';

const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
const { askEngine, findGodotBinaries } = await lib('engine/oracle.mjs');
await lib('rules/index.mjs');

const argv = process.argv.slice(2);
const corpus = argv[0] && resolve(argv[0]);
const want = argv[1];
if (!corpus || !want) {
  console.error('usage: node tools/mutate-agree.mjs <corpus folder> <engine version prefix> [--only a/b,c/d] [--limit N] [--skip N] [--partial rows.jsonl] [--out summary.json]');
  process.exit(2);
}
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i === -1 ? undefined : argv[i + 1]; };
const limit = Number(opt('limit') ?? 1e9);
const skip = Number(opt('skip') ?? 0);
const out = opt('out');
const only = opt('only')?.split(','); // project names relative to the corpus
const partial = opt('partial');
const engine = findGodotBinaries({}).find((b) => b.version.startsWith(want));
if (!engine) { console.error(`no Godot ${want} found`); process.exit(2); }
const MATCH = /Cannot infer the type of|inferred from a Variant value/;

function* projects(root, depth = 0) {
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
  if (entries.some((e) => e.name === 'project.godot')) { yield root; return; }
  if (depth > 6) return;
  for (const e of entries) {
    if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'addons') yield* projects(join(root, e.name), depth + 1);
  }
}

function* scripts(root, dir = root) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'addons' || e.name === 'node_modules') continue;
    const abs = join(dir, e.name);
    if (e.isDirectory()) yield* scripts(root, abs);
    else if (e.name.endsWith('.gd')) yield abs;
  }
}

const DECL = /^(\s*(?:@[A-Za-z_]+(?:\([^)]*\))?\s+)*)var\s+([A-Za-z_]\w*)\s*=\s*(\S.*)$/;

const rows = [];
const doneNames = new Set();
if (partial && existsSync(partial)) {
  for (const line of readFileSync(partial, 'utf8').split('\n').filter(Boolean)) { const row = JSON.parse(line); rows.push(row); doneNames.add(row.project); }
}
const record = (row) => { rows.push(row); if (partial) appendFileSync(partial, `${JSON.stringify(row)}\n`); };
let done = 0;
let index = 0;
for (const root of projects(corpus)) {
  if (index++ < skip) continue;
  if (done >= limit) break;
  const name = relative(corpus, root);
  if (only && !only.includes(name)) continue;
  done++;
  if (doneNames.has(name)) continue;
  const copy = mkdtempSync(join(tmpdir(), 'unslop-godot-mut-'));
  try {
    cpSync(root, copy, { recursive: true, filter: (s) => !/\/(\.git|\.godot|node_modules)(\/|$)/.test(s) });
    const mutated = new Map(); // rel -> Set(line)
    const texts = new Map();
    for (const abs of scripts(copy)) {
      const rel = relative(copy, abs);
      const lines = readFileSync(abs, 'utf8').split('\n');
      const changed = new Set();
      for (let i = 0; i < lines.length; i++) {
        const m = DECL.exec(lines[i]);
        if (!m || /^\s*#/.test(lines[i])) continue;
        // keep to declarations that end on this line
        const rest = m[3];
        const opens = (rest.match(/[([{]/g) ?? []).length;
        const closes = (rest.match(/[)\]}]/g) ?? []).length;
        if (opens !== closes) continue;
        lines[i] = `${m[1]}var ${m[2]} := ${m[3]}`;
        changed.add(i + 1);
      }
      if (changed.size) {
        writeFileSync(abs, lines.join('\n'));
        mutated.set(rel, changed);
      }
      texts.set(rel, lines);
    }
    if (!mutated.size) { record({ project: name, mutated: 0 }); continue; }

    // what T001 says
    const project = openProject(copy, {});
    const scan = scanProject(project, { only: ['T001'] });
    const flagged = new Map();
    for (const f of scan.findings) (flagged.get(f.file) ?? flagged.set(f.file, new Set()).get(f.file)).add(f.line);

    // what the engine says
    const files = [...texts.keys()];
    const r = await askEngine(copy, files, { godot: engine.path, timeoutMs: 180_000 });
    if (r.crashed || r.timedOut || r.refused || !r.finished) { record({ project: name, error: `engine run did not finish (crashed ${r.crashed}, timeout ${r.timedOut})` }); if (r.crashed || r.refused) break; continue; }
    const rejected = new Map();
    for (const e of r.errors) if (MATCH.test(e.message)) (rejected.get(e.file) ?? rejected.set(e.file, new Set()).get(e.file)).add(e.line);

    let tp = 0; let fp = []; let fn = [];
    const total = [...mutated.values()].reduce((n, s) => n + s.size, 0);
    for (const rel of new Set([...flagged.keys(), ...rejected.keys()])) {
      const f = flagged.get(rel) ?? new Set();
      const e = rejected.get(rel) ?? new Set();
      for (const line of f) {
        if (e.has(line)) tp++;
        else fp.push({ file: rel, line, text: texts.get(rel)?.[line - 1]?.trim().slice(0, 160) });
      }
      for (const line of e) if (!f.has(line)) fn.push({ file: rel, line, text: texts.get(rel)?.[line - 1]?.trim().slice(0, 160), engine: r.errors.find((x) => x.file === rel && x.line === line && MATCH.test(x.message))?.message });
    }
    record({ project: name, mutated: total, engineRejected: [...rejected.values()].reduce((n, s) => n + s.size, 0), flagged: [...flagged.values()].reduce((n, s) => n + s.size, 0), tp, fp, fn });
    console.log(`${name.padEnd(48)} mutated ${String(total).padStart(4)}  engine ${String(rows.at(-1).engineRejected).padStart(4)}  T001 ${String(rows.at(-1).flagged).padStart(4)}  agree ${String(tp).padStart(4)}  FP ${fp.length}  FN ${fn.length}`);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}
const sum = (k) => rows.reduce((n, r) => n + (typeof r[k] === 'number' ? r[k] : r[k]?.length ?? 0), 0);
console.log(`\nprojects ${rows.length}  mutated ${sum('mutated')}  engine-rejected ${sum('engineRejected')}  T001-flagged ${sum('flagged')}  agree ${sum('tp')}  false positives ${sum('fp')}  misses ${sum('fn')}`);
if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
