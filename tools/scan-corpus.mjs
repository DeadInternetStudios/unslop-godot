#!/usr/bin/env node
// Scan whole folders of Godot projects and say what the rules find. This is how a rule is checked
// for false positives before it ships: the official demos (tools/fetch-corpus.mjs) are written by
// people who know Godot, so a finding there needs a reason.
//
//   node tools/scan-corpus.mjs <folder or project> ... [--only A001,T0] [--godot 4.2] [--out findings.json] [--projects] [--list]
//
// A folder is searched for project.godot files, a project is scanned as it is. The scan is static
// (no engine is started). `--only` takes rule IDs or prefixes, `--projects` prints one line per
// project, `--list` prints every finding. Projects are read, never changed.

import { readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { lib } from '../tests/helpers.mjs';

const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
await lib('rules/index.mjs');

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? null : args.splice(at, 2)[1];
};
const bool = (name) => {
  const at = args.indexOf(name);
  if (at === -1) return false;
  args.splice(at, 1);
  return true;
};
const only = flag('--only')?.split(',');
const godot = flag('--godot') ?? undefined;
const out = flag('--out');
const perProject = bool('--projects');
const listAll = bool('--list');
const roots = args;
if (!roots.length) {
  console.error('usage: node tools/scan-corpus.mjs <folder or project> ... [--only IDS] [--godot 4.2] [--out file.json] [--projects] [--list]');
  process.exit(2);
}

function* projectsUnder(root, depth = 0) {
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
  if (entries.some((e) => e.name === 'project.godot')) { yield root; return; }
  if (depth > 6) return;
  for (const e of entries) {
    if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'addons') yield* projectsUnder(join(root, e.name), depth + 1);
  }
}

const tilde = (p) => p.replace(homedir(), '~');
const all = [];
const byRule = new Map();
const internal = [];
let projects = 0;
let scripts = 0;
let ms = 0;
for (const base of roots.map((r) => resolve(r))) {
  for (const root of projectsUnder(base)) {
    let project;
    try { project = openProject(root, { godot }); } catch (err) { console.error(`cannot open ${tilde(root)}: ${err.message}`); continue; }
    const result = scanProject(project, { only });
    projects++;
    scripts += result.stats.files;
    ms += result.stats.ms;
    for (const e of result.internalErrors) internal.push({ root, ...e });
    const here = {};
    for (const f of result.findings) {
      all.push({ project: relative(base, root) || '.', root: tilde(root), ...f });
      byRule.set(f.id, (byRule.get(f.id) ?? 0) + 1);
      here[f.id] = (here[f.id] ?? 0) + 1;
    }
    if (perProject) console.log(`${tilde(root).padEnd(60)} ${String(result.stats.files).padStart(4)} files  ${String(result.findings.length).padStart(4)} findings  ${JSON.stringify(here)}`);
  }
}
if (listAll) for (const f of all) console.log(`${f.project}/${f.file}:${f.line}  ${f.id} ${f.severity}  ${f.message.slice(0, 200)}`);
console.log(`${projects} projects, ${scripts} scripts, ${ms} ms, ${all.length} findings, ${internal.length} internal errors`);
if (byRule.size) console.log([...byRule].sort().map(([k, v]) => `${k}:${v}`).join('  '));
for (const e of internal.slice(0, 5)) console.log(`INTERNAL ${e.rule} ${e.file} ${e.message}`);
if (out) writeFileSync(out, JSON.stringify(all, null, 1));
process.exitCode = internal.length ? 1 : 0;
