// The same projects, scanned as if they were made for different Godot versions.
//
//   node tools/version-drift.mjs <folder or project> ... [--godot 4.0,4.3,4.7] [--only V,T0]
//
// The rules that talk about versions (V010 "newer than your Godot", V012 "deprecated", V013
// "Godot 3 API", V020 "syntax newer than your Godot", T001 "no type for :=") should move when
// the version does. The rest should not: a rule that fires on the same line at 4.0 and at 4.7
// is not version-aware, which is fine for most rules and wrong for those five.
//
// Nothing is written and no engine is started. Projects are read, never changed.
import { readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lib } from '../tests/helpers.mjs';
const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
await lib('rules/index.mjs');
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
 * Scan every project once per version and count findings per rule. Returns
 * `{ versions, projects, rules: [{ id, counts }], totals, moved }`, where `counts` is one number
 * per version and `moved` counts the rules whose counts are not all the same.
 */
export function drift(roots, { versions = ['4.0', '4.2', '4.3', '4.4', '4.6', '4.7'], only } = {}) {
  const byRule = new Map();
  let projects = 0;
  for (const base of roots.map((r) => resolve(r))) {
    for (const root of projectsUnder(base)) {
      for (const godot of versions) {
        let project;
        try { project = openProject(root, { godot }); } catch { continue; }
        const result = scanProject(project, { only });
        if (godot === versions[0]) projects++;
        for (const f of result.findings) {
          if (!byRule.has(f.id)) byRule.set(f.id, versions.map(() => 0));
          const row = byRule.get(f.id);
          row[versions.indexOf(godot)] += 1;
        }
      }
    }
  }
  const rules = [...byRule.keys()].sort().map((id) => ({ id, counts: byRule.get(id) }));
  const totals = versions.map((_, i) => rules.reduce((n, r) => n + r.counts[i], 0));
  const moved = rules.filter((r) => new Set(r.counts).size > 1).length;
  return { versions, projects, rules, totals, moved };
}
/** The drift as a table, one row per rule and a `·` where it found nothing. */
export function renderTable({ versions, projects, rules, totals, moved }) {
  const rows = [['rule', ...versions]];
  for (const r of rules) rows.push([r.id, ...r.counts.map((n) => (n ? String(n) : '·'))]);
  rows.push(['all', ...totals.map(String)]);
  const width = Math.max(...versions.map((v) => v.length), 5) + 2;
  const line = (cells) => cells.map((c, i) => (i === 0 ? String(c).padEnd(6) : String(c).padStart(width))).join('');
  const head = rows.slice(0, 1 + rules.length + 1);
  const out = head.map(line).join('\n');
  return `${out}\n\n${projects} projects, ${rules.length} rules fired, ${moved} of them moved between ${versions[0]} and ${versions.at(-1)}.\n`;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at === -1 ? null : args.splice(at, 2)[1];
  };
  const only = flag('--only')?.split(',');
  const versions = (flag('--godot') ?? '4.0,4.2,4.3,4.4,4.6,4.7').split(',');
  if (!args.length) {
    console.error('usage: node tools/version-drift.mjs <folder or project> ... [--godot 4.0,4.3,4.7] [--only IDS]');
    process.exit(2);
  }
  process.stdout.write(renderTable(drift(args, { versions, only })));
}
