#!/usr/bin/env node
// Two scanners, one project: what the static scan finds that the engine never says, and what the
// engine says that the scan cannot explain.
//
//   node tools/engine-coverage.mjs <folder or project> ... [--godot 4.2] [--limit 20] [--list] [--assets]
//
// The engine (askEngine, on a throw-away copy) loads every script and scene and prints what it
// finds when it loads them. The scan reads the same files without running anything. Their union
// is the point: the engine proves a line breaks, and the scan reaches what only breaks when the
// line runs (`this.thing()` on a typed object the class does not have, a path that does not
// exist, an API that is not in this version).
//
// `agreed`   an engine message that a scan finding on the same file and line explains
// `engine`   an engine message nothing in the scan explains: a gap in the rules
// `scan`     a scan error on a file the engine loaded clean: the scan is reaching past the engine
//
// Nothing is written and no project is changed: the engine runs on a copy. This starts engines,
// which is why it is a tool and not a test.

import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lib } from '../tests/helpers.mjs';

const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
const { checkProject, engineSilent } = await lib('engine/check.mjs');
const { findGodotBinaries } = await lib('engine/oracle.mjs');
const { resolveVersions } = await lib('version.mjs');
await lib('rules/index.mjs');

/**
 * A project whose assets are missing is not evidence about a scanner: the engine prints one
 * message per missing texture, font and binary resource, and no rule can be expected to explain
 * those. The corpus was fetched as scripts and scenes only, so it cannot be measured this way.
 * `--assets` says the project does have its assets and every message counts.
 */
export const MISSING_ASSET = /Resource file not found|Failed loading resource|Error loading resource|Could not preload resource|referenced non-existent resource|invalid UID|Unrecognized binary resource|or its base class cannot be instantiated|Can't create sub resource/;

/** Is this engine message about the code, rather than about a file the project does not have? */
export const aboutCode = (f) => f.explainedBy.length > 0 || !MISSING_ASSET.test(f.message ?? '');

/** Every project at or below `root`, six folders deep at most. */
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
 * The join of one project's scan and engine check, counted. Both halves come from the engine
 * module's own definitions: `explainedBy` on an engine message, and `engineSilent` for the scan
 * errors the engine loaded a file for and said nothing about. Counting a scan error on a file the
 * engine never loaded would credit the scan with reaching past the engine on `project.godot`.
 */
export function compare(scan, check, { assets = false } = {}) {
  const engine = check.findings.filter((f) => f.source === 'engine' && (assets || aboutCode(f)));
  const agreed = engine.filter((f) => f.explainedBy.length);
  const alone = engine.filter((f) => !f.explainedBy.length);
  const noise = check.findings.filter((f) => f.source === 'engine' && !assets && !aboutCode(f)).length;
  return { engine: engine.length, agreed: agreed.length, engineOnly: alone, scanOnly: engineSilent(check, scan), assetNoise: noise };
}

async function cli(argv) {
  const args = [...argv];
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
  const godot = flag('--godot') ?? undefined;
  const limit = Number(flag('--limit') ?? 20);
  const listAll = bool('--list');
  const assets = bool('--assets');
  const roots = args;
  if (!roots.length) throw new Error('usage: node tools/engine-coverage.mjs <folder or project> ... [--godot 4.2] [--limit 20] [--list] [--assets]');

  const tilde = (p) => p.replace(homedir(), '~');
  const totals = { projects: 0, loaded: 0, engine: 0, agreed: 0, engineOnly: 0, scanOnly: 0, scanErrors: 0, assetNoise: 0 };
  const gaps = new Map();
  const reached = new Map();
  for (const base of roots.map((r) => resolve(r))) {
    for (const root of projectsUnder(base)) {
      if (totals.projects >= limit) break;
      let project;
      try { project = openProject(root, { godot }); } catch (err) { console.error(`cannot open ${tilde(root)}: ${err.message}`); continue; }
      const found = resolveVersions({ project, binaries: findGodotBinaries({ search: true }) });
      if (!found.chosen) { console.error(`${tilde(relative(base, root))}: no binary for ${project.facts.target.label}`); continue; }
      totals.projects++;
      const scan = scanProject(project);
      let check;
      try {
        check = await checkProject(project, { binary: found.chosen, relation: found.relation, scan, timeoutMs: 180_000 });
      } catch (err) { console.error(`${tilde(relative(base, root))}: the engine did not run: ${err.message}`); continue; }
      if (!check.ran) { console.error(`${tilde(relative(base, root))}: the engine did not run`); continue; }
      totals.loaded++;
      const c = compare(scan, check, { assets });
      totals.engine += c.engine;
      totals.agreed += c.agreed;
      totals.engineOnly += c.engineOnly.length;
      totals.scanOnly += c.scanOnly.length;
      totals.assetNoise += c.assetNoise;
      totals.scanErrors += scan.findings.filter((f) => f.severity === 'error' && check.requested.includes(f.file)).length;
      for (const f of c.engineOnly) {
        const head = f.message.replace(/[`"'(\[].*$/, '').trim().slice(0, 60);
        gaps.set(head, (gaps.get(head) ?? 0) + 1);
      }
      for (const f of c.scanOnly) reached.set(f.id, (reached.get(f.id) ?? 0) + 1);
      if (listAll) {
        console.log(`${tilde(relative(base, root))}: engine ${c.engine}, agreed ${c.agreed}, engine only ${c.engineOnly.length}, scan only ${c.scanOnly.length}`);
        for (const f of c.engineOnly) console.log(`   ENGINE ONLY ${f.file}:${f.line ?? '?'} ${f.message.slice(0, 120)}`);
        for (const f of c.scanOnly) console.log(`   SCAN ONLY   ${f.file}:${f.line} ${f.id} ${f.message.slice(0, 110)}`);
      }
    }
  }
  const pct = (n) => (totals.engine ? `${Math.round((n / totals.engine) * 100)}%` : '—');
  console.log(`${totals.projects} projects, ${totals.loaded} checked by an engine`);
  console.log(`engine messages ${totals.engine}: ${totals.agreed} explained by the scan (${pct(totals.agreed)}), ${totals.engineOnly} not (${pct(totals.engineOnly)})`);
  console.log(`scan errors ${totals.scanErrors}: ${totals.scanOnly} on files the engine loaded clean (${Math.round((totals.scanOnly / Math.max(totals.scanErrors, 1)) * 100)}%)`);
  if (totals.assetNoise) console.log(`set aside ${totals.assetNoise} engine messages about assets the project does not include (--assets disables this)`);
  if (gaps.size) console.log(`engine messages nothing explains: ${[...gaps].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${v}× ${k}`).join(' | ')}`);
  if (reached.size) console.log(`scan-only by rule: ${[...reached].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exit(2); });
}
