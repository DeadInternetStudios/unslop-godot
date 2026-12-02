#!/usr/bin/env node
// Build skills/unslop-godot/facts/renames_3to4.json from the engine's own
// project converter: editor/project_upgrade/renames_map_3_to_4.cpp.
//
//   node tools/build-renames.mjs [tag] [--out dir]     default: the newest tag in tools/data/stable-tags.json
//
// Active entries are `confidence: high`. Entries the engine commented out
// because they are ambiguous (`// { "instance", "instantiate" }, // PackedScene`)
// are kept as `confidence: context`: they may only fire when the receiver is
// known to be one of the classes named in the trailing comment.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EngineSource } from './lib/engine-source.mjs';
import { newestTag, parseBuildArgs, readStableTags } from './lib/tags.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const TABLES = {
  gdscript_function_renames: 'function',
  gdscript_properties_renames: 'property',
  gdscript_signals_renames: 'signal',
  enum_renames: 'enum',
  color_renames: 'color',
  builtin_types_renames: 'builtin_type',
  class_renames: 'class',
  shaders_renames: 'shader',
  project_settings_renames: 'project_setting',
  project_godot_renames: 'project_godot',
  input_map_renames: 'input_map',
  theme_override_renames: 'theme_override',
};

const ENTRY = /^\s*(\/\/\s*)?\{\s*"((?:[^"\\]|\\.)*)"\s*,\s*(?:"((?:[^"\\]|\\.)*)"|[A-Za-z_]+\(\s*([A-Za-z_0-9]+)\s*\))\s*\}\s*,?\s*(?:\/\/\s*(.*))?$/;
const unescape = (s) => s.replace(/\\(.)/g, '$1');
const TABLE_START = /^const char \*RenamesMap3To4::(\w+)\[\]\[2\]\s*=\s*\{/;

export function parseRenames(text) {
  const tables = {};
  let current = null;
  for (const line of text.split('\n')) {
    const start = TABLE_START.exec(line);
    if (start) {
      current = TABLES[start[1]] ? { key: TABLES[start[1]], rows: [] } : null;
      continue;
    }
    if (!current) continue;
    if (/^\};/.test(line)) {
      tables[current.key] = current.rows;
      current = null;
      continue;
    }
    const m = ENTRY.exec(line);
    if (!m) continue;
    const row = { from: unescape(m[2]), to: unescape(m[3] ?? m[4]), conf: m[1] ? 'context' : 'high' };
    const comment = (m[5] ?? '').trim();
    if (comment) {
      row.note = comment.replace(/\s+/g, ' ').slice(0, 240);
      // "// BaseButton, ViewportContainer -- Breaks Node": the classes before "--" own the old name.
      const owners = comment.split('--')[0].split(',').map((s) => s.trim()).filter((s) => /^[A-Z][A-Za-z0-9]*$/.test(s));
      if (owners.length && row.conf === 'context') row.receivers = owners;
    }
    current.rows.push(row);
  }
  return tables;
}

/** Read the rename tables of `tag` and write renames_3to4.json into `out`. */
export function writeRenames({ tag = newestTag(readStableTags()), out = join(ROOT, 'skills/unslop-godot/facts'), engine = new EngineSource() } = {}) {
  const commit = engine.checkout(tag);
  const rel = engine.exists('editor/project_upgrade/renames_map_3_to_4.cpp') ? 'editor/project_upgrade/renames_map_3_to_4.cpp' : 'editor/renames_map_3_to_4.cpp';
  const tables = parseRenames(engine.read(rel));
  const counts = {};
  for (const [k, rows] of Object.entries(tables)) counts[k] = { high: rows.filter((r) => r.conf === 'high').length, context: rows.filter((r) => r.conf === 'context').length };
  mkdirSync(out, { recursive: true });
  const data = { schema: 1, source: `https://github.com/godotengine/godot/blob/${tag}/${rel}`, tag, commit, counts, tables };
  writeFileSync(join(out, 'renames_3to4.json'), `${JSON.stringify(data)}\n`);
  return counts;
}

function main() {
  const opts = parseBuildArgs(process.argv.slice(2));
  const counts = writeRenames({ tag: opts.tags?.[0], out: opts.out ?? undefined });
  console.error(`wrote ${Object.values(counts).reduce((a, c) => a + c.high + c.context, 0)} entries`);
  console.table(counts);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
