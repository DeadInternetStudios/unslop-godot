#!/usr/bin/env node
// Build skills/unslop-godot/facts/warnings.json from the engine's own source.
//
// GDScript has a table of warnings. Each one has a name (UNUSED_VARIABLE), a project setting
// (`debug/gdscript/warnings/unused_variable`) and a default level: ignore, warn or error.
// Some default to error, which is why a script can fail to load for what looks like a style
// problem (an `@onready` missing, a `:=` on a Variant). The table is in
// modules/gdscript/gdscript_warning.h, and the list grows with the versions.
//
// `check --strict` needs to know which warnings exist in the project's Godot version, and the
// report needs to say which ones are errors by default, so this reads the header of the last
// stable tag of every 4.x minor from the same sparse clone the other generators use.
//
//   node tools/build-warnings.mjs [--tags a,b | tag ...] [--out dir]
//   default: the last stable tag of every minor in tools/data/stable-tags.json

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EngineSource } from './lib/engine-source.mjs';
import { lastOfEachMinor, parseBuildArgs, readStableTags } from './lib/tags.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FACTS = join(ROOT, 'skills', 'unslop-godot', 'facts');
const HEADER = /modules\/gdscript\/gdscript_warning\.h$/;
const LEVEL = /^\s*(IGNORE|WARN|ERROR),\s*\/\/\s*([A-Z][A-Z0-9_]*)\b/;

/** `{ NAME: 'ignore' | 'warn' | 'error' }` in the order the header lists them. */
export function parseWarnings(text) {
  const start = text.indexOf('default_warning_levels[]');
  if (start === -1) throw new Error('default_warning_levels[] not found in gdscript_warning.h');
  const end = text.indexOf('};', start);
  const out = {};
  for (const line of text.slice(start, end).split('\n')) {
    const m = LEVEL.exec(line);
    if (m) out[m[2]] = m[1].toLowerCase();
  }
  return out;
}

const minorOf = (tag) => /^(\d+\.\d+)/.exec(tag)[1];

/** Read the warning table of every tag and write warnings.json into `out`. */
export function writeWarnings({ tags = lastOfEachMinor(readStableTags()), out = FACTS, source = new EngineSource(), log = () => {} } = {}) {
  source.ensureRepo();
  const versions = [];
  const tagged = {};
  const levels = {};
  for (const tag of tags) {
    const commit = source.fetchTag(tag);
    const minor = minorOf(tag);
    const files = source.readMatching(tag, HEADER);
    if (files.length !== 1) throw new Error(`${tag}: expected one gdscript_warning.h, found ${files.length}`);
    const table = parseWarnings(files[0].text);
    versions.push(minor);
    tagged[minor] = { tag, commit };
    levels[minor] = table;
    log(`${tag}: ${Object.keys(table).length} warnings, ${Object.values(table).filter((l) => l === 'error').length} error by default`);
  }
  const file = join(out, 'warnings.json');
  mkdirSync(out, { recursive: true });
  writeFileSync(file, `${JSON.stringify({
    schema: 1,
    about: 'GDScript warnings and their default level (ignore, warn, error) by minor version. Read from modules/gdscript/gdscript_warning.h of each tag. The project setting for a warning is debug/gdscript/warnings/<name in lower case>.',
    versions,
    tags: tagged,
    levels,
  }, null, 1)}\n`);
  return file;
}

async function main() {
  const argv = process.argv.slice(2);
  const opts = parseBuildArgs(argv);
  const file = writeWarnings({ tags: opts.tags ?? undefined, out: opts.out ?? FACTS, log: console.log });
  console.log(`wrote ${file}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
