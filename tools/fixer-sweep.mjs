#!/usr/bin/env node
// Does the fixer keep its promises on code nobody wrote for it?
//
//   node tools/fixer-sweep.mjs tests/fixtures/rules ~/.cache/unslop-godot/corpus/demos-4.2 ...
//
// Section 5 of docs/proofs.md checks the fixer against a model of a project. This checks the four
// promises a person can see from outside, on real folders: it writes only source files, a second
// run changes nothing, nothing is put back when nothing failed, and no fix leaves a new error.
//
// Each project is copied to a temporary folder first, so nothing in the repository is changed.
// A fixture is loaded the way `tests/harness.mjs` loads it, stubs and all, so a script that names
// `res://enemy.tscn` is scanned the way the test scans it rather than as a broken path.
//
// `wrote a file it must not` covers anything outside `.gd`, `.tscn`, `.tres` and `.gdshader`, and
// anything under `addons/` or `.godot/`, or named `project.godot`, `*.import` or `*.uid`.

import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { ROOT, lib } from '../tests/helpers.mjs';

const { applyFixes } = await lib('fix/apply.mjs');
await lib('rules/index.mjs');

const SOURCE = /\.(gd|tscn|tres|gdshader)$/;
const FORBIDDEN = /(^|\/)addons\/|(^|\/)\.godot\/|(^|\/)project\.godot$|\.import$|\.uid$/;

/** Every file below `dir`, by path, hashed. `.unslop` and `.godot` are the tool's own state. */
export function snapshot(dir) {
  const out = new Map();
  const walk = (at) => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      if (e.name === '.unslop' || e.name === '.godot') continue;
      const path = join(at, e.name);
      if (e.isDirectory()) walk(path);
      else out.set(relative(dir, path).split(sep).join('/'), createHash('sha1').update(readFileSync(path)).digest('hex'));
    }
  };
  walk(dir);
  return out;
}

/** The paths whose content differs between two snapshots, sorted. */
export const changedPaths = (before, after) => [...after.keys()].filter((k) => after.get(k) !== before.get(k)).sort();

/** Paths a fixer must never write: not source, or in a place the rail refuses. */
export const forbiddenWrites = (paths) => paths.filter((p) => !SOURCE.test(p) || FORBIDDEN.test(p));

/** A copy of `from` in a new temporary folder, leaving the tool's own state behind. */
export function copyToTemp(from) {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-'));
  cpSync(from, dir, { recursive: true, filter: (src) => !/[\\/]\.(unslop|godot)$/.test(src) });
  return dir;
}

/** The fixtures under a rule folder, loaded by the harness so stubs and project.godot are present. */
export async function fixturesUnder(dir) {
  const { loadFixture } = await import('../tests/harness.mjs');
  const names = [];
  for (const name of readdirSync(dir).sort()) {
    if (/^(bad|good)/.test(name)) names.push(name);
    else if (!name.includes('.')) {
      const inner = join(dir, name);
      if (statSync(inner).isDirectory()) for (const sub of readdirSync(inner).sort()) if (/^(bad|good)/.test(sub)) names.push(join(name, sub));
    }
  }
  const out = [];
  for (const name of names) {
    try {
      const { files } = loadFixture(join(dir, name));
      out.push({ name, files });
    } catch { /* not a fixture */ }
  }
  return out;
}

/** Write a loaded fixture to a temporary folder as a project. */
export function materialize(files) {
  const dir = mkdtempSync(join(tmpdir(), 'fixture-'));
  for (const [rel, text] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return dir;
}

/** Every project at or below `root`, six folders deep at most, never inside `addons/`. */
export function* projectsUnder(root, depth = 0) {
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
  if (entries.some((e) => e.name === 'project.godot')) { yield root; return; }
  if (depth > 6) return;
  for (const e of entries) {
    if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'addons') {
      yield* projectsUnder(join(root, e.name), depth + 1);
    }
  }
}

/**
 * One project through the four promises. Returns what it saw, with the paths that broke each one.
 * `applyFixes` is the tool's own function, so this is the code `unslop fix` runs, not a copy of it.
 */
export function sweepOne(dir, apply = applyFixes) {
  const before = snapshot(dir);
  const first = apply(dir, { tiers: ['auto', 'review'], backupFirst: true });
  const afterOne = snapshot(dir);
  const written = changedPaths(before, afterOne);
  const illegal = forbiddenWrites(written);
  const second = apply(dir, { tiers: ['auto', 'review'], backupFirst: true });
  const afterTwo = snapshot(dir);
  const changedAgain = changedPaths(afterOne, afterTwo);
  return {
    applied: first.applied.length,
    files: written.length,
    written,
    illegal,
    reverted: first.reverted.length,
    secondApplied: second.applied.length,
    changedAgain,
    newErrors: first.uncovered.filter((f) => f.severity === 'error'),
    leftovers: [...afterTwo.keys()].filter((k) => /override\.cfg$|\.tmp$|~$/.test(k)),
  };
}

/**
 * What to sweep under a folder. Three shapes: a rule folder (`bad*`/`good*` files in it), a folder
 * of rule folders (`tests/fixtures/rules`), or a folder of Godot projects (the corpus).
 */
export async function unitsUnder(root) {
  const entries = readdirSync(root).sort();
  if (entries.some((n) => /^(bad|good)/.test(n)) && !entries.includes('project.godot')) {
    return (await fixturesUnder(root)).map((f) => ({ name: f.name, files: f.files }));
  }
  const looksLikeRuleFolders = entries.every((n) => !n.includes('.')) && entries.length > 0
    && entries.every((n) => { try { return statSync(join(root, n)).isDirectory(); } catch { return false; } })
    && readdirSync(join(root, entries[0])).some((n) => /^(bad|good)/.test(n));
  if (looksLikeRuleFolders) {
    const out = [];
    for (const name of entries) for (const f of await fixturesUnder(join(root, name))) out.push({ name: `${name}/${f.name}`, files: f.files });
    return out;
  }
  return [...projectsUnder(root)].map((p) => ({ name: relative(root, p) || '.', dir: p }));
}

async function cli(argv) {
  const roots = argv.map((r) => resolve(r));
  if (!roots.length) throw new Error('usage: node tools/fixer-sweep.mjs <folder or project> ...');
  const totals = { where: [], projects: 0, applied: 0, files: 0, illegal: [], second: [], reverted: 0, leftovers: [], newErrors: [] };
  for (const root of roots) {
    const work = await unitsUnder(root);
    const row = { where: root.replace(`${ROOT}/`, ''), projects: 0, applied: 0, files: 0, bad: 0 };
    for (const w of work) {
      const dir = w.dir ? copyToTemp(w.dir) : materialize(w.files);
      let seen;
      try { seen = sweepOne(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
      row.projects++;
      row.applied += seen.applied;
      row.files += seen.files;
      if (seen.illegal.length) { row.bad++; totals.illegal.push(`${w.name}: ${seen.illegal.slice(0, 3).join(', ')}`); }
      if (seen.changedAgain.length || seen.secondApplied) { row.bad++; totals.second.push(`${w.name}: ${seen.changedAgain.slice(0, 2).join(', ') || `${seen.secondApplied} applied`}`); }
      totals.reverted += seen.reverted;
      totals.leftovers.push(...seen.leftovers.map((p) => `${w.name}: ${p}`));
      totals.newErrors.push(...seen.newErrors.map((f) => `${w.name}: ${f.id} ${f.file}:${f.line}`));
    }
    totals.where.push(row);
  }
  for (const r of totals.where) {
    const ruled = r.projects > 0;
    console.log(`${r.where}: ${r.projects} projects, ${r.applied} fixes, ${r.files} files rewritten, ${r.bad} broke a promise`);
  }
  const sum = (k) => totals.where.reduce((n, r) => n + r[k], 0);
  console.log(`all: ${sum('projects')} projects, ${sum('applied')} fixes, ${sum('files')} files rewritten`);
  console.log(`wrote a file it must not ${totals.illegal.length}, second run changed something ${totals.second.length}, put back ${totals.reverted}, left a file behind ${totals.leftovers.length}, new errors ${totals.newErrors.length}`);
  for (const line of [...totals.illegal, ...totals.second, ...totals.newErrors].slice(0, 8)) console.log(' ', line);
  return totals;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exit(2); });
}
