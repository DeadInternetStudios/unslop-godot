// The engine's Godot 3 to 4 rename tables (facts/renames_3to4.json), indexed
// by old name and checked against the facts for the project's version before
// any rule trusts an entry: the tables are the engine's own, and a few
// entries are wrong or only right in a narrow place.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_FACTS_DIR } from '../facts.mjs';

let CACHE = null;

export function loadRenames(dir = DEFAULT_FACTS_DIR) {
  if (CACHE) return CACHE;
  const file = join(dir, 'renames_3to4.json');
  if (!existsSync(file)) throw new Error(`renames not found at ${file}; run: node tools/build-renames.mjs`);
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const tables = {};
  for (const [kind, rows] of Object.entries(raw.tables)) {
    const m = new Map();
    for (const row of rows) {
      let slot = m.get(row.from);
      if (!slot) m.set(row.from, (slot = { high: null, context: [] }));
      if (row.conf === 'high') slot.high ??= row;
      else slot.context.push(row);
    }
    tables[kind] = m;
  }
  CACHE = { raw, tables };
  return CACHE;
}

/**
 * Does the replacement named by a rename exist at the target version?
 * An entry whose `to` is missing there is not applied: the engine's table
 * has a few reversed rows (SIDE_BOTTOM -> MARGIN_BOTTOM).
 */
export function replacementExists(kind, to, resolver) {
  const facts = resolver.facts;
  switch (kind) {
    case 'class': case 'builtin_type': return facts.hasClass(to);
    case 'function': return !!facts.resolveGlobal(to) || facts.memberExists(to);
    case 'property': return facts.memberExists(to);
    case 'enum': return !!facts.resolveGlobal(to) || facts.memberExists(to);
    case 'color': return !!facts.resolve('Color', to);
    case 'signal': return facts.memberExists(to);
    default: return true;
  }
}

/** True when the name is a Godot 3 name some V rule reports (so A001 stays quiet about it). */
export function isKnownRename(name) {
  const { tables } = loadRenames();
  for (const kind of ['class', 'builtin_type', 'function', 'property', 'enum', 'color', 'signal']) {
    const slot = tables[kind].get(name);
    if (slot?.high) return true;
  }
  return GONE.has(name);
}

const GONE = new Set(['parse_json', 'to_json', 'validate_json', 'MARGIN_LEFT', 'MARGIN_TOP', 'MARGIN_RIGHT', 'MARGIN_BOTTOM', 'yield', 'tool', 'export', 'onready', 'setget', 'instance', 'empty', 'update']);
