#!/usr/bin/env node
// Build skills/unslop-godot/facts/godot3.json.gz: every name in the Godot 3.6
// class reference, so the tool can tell "this is Godot 3 code" from "this name
// was made up".
//
//   node tools/build-godot3.mjs            fetch 3.6-stable and write the file
//   node tools/build-godot3.mjs --check    rebuild in memory and fail when the file differs
//
// Names only: no signatures, no prose. The shape is
//   { schema, tag, commit, classes: { Name: { i: inherits, m: [methods], p: [properties],
//     s: [signals], c: [constants] } } }
// with every list sorted, so the same tag always gives the same bytes.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { readAllClasses } from './lib/class-docs.mjs';
import { EngineSource } from './lib/engine-source.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
export const GODOT3_TAG = '3.6-stable';
export const GODOT3_PATH = join(ROOT, 'skills/unslop-godot/facts/godot3.json.gz');

/** The records of the tag, as the plain object that is stored. */
export function buildGodot3({ src, tag = GODOT3_TAG } = {}) {
  const engine = src ? new EngineSource(src) : new EngineSource();
  const commit = engine.checkout(tag);
  const { classes: docs, problems } = readAllClasses(engine.dir, engine.docDirs());
  const classes = {};
  for (const name of [...docs.keys()].sort()) {
    const rec = docs.get(name);
    const entry = { i: rec.inherits };
    // A property's setter and getter are methods a script can call (`OS.get_window_size()`), though the
    // reference lists only the property.
    const methods = new Set(rec.methods.keys());
    for (const v of rec.props.values()) for (const accessor of [v.setter, v.getter]) if (accessor) methods.add(accessor);
    for (const [key, names] of [['m', methods], ['p', rec.props.keys()], ['s', rec.signals.keys()], ['c', rec.consts.keys()]]) {
      const list = [...names].sort();
      if (list.length) entry[key] = list;
    }
    classes[name] = entry;
  }
  return { data: { schema: 1, tag, commit, source: 'https://github.com/godotengine/godot', classes }, problems };
}

export function encodeGodot3(data) {
  return gzipSync(Buffer.from(JSON.stringify(data)), { level: 9, mtime: 0 });
}

function main() {
  const check = process.argv.includes('--check');
  const { data, problems } = buildGodot3();
  for (const p of problems) console.error(`problem: ${p}`);
  const gz = encodeGodot3(data);
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  if (check) {
    const have = existsSync(GODOT3_PATH) ? readFileSync(GODOT3_PATH) : null;
    const same = have && JSON.stringify(JSON.parse(gunzipSync(have).toString('utf8'))) === JSON.stringify(data);
    if (!same) {
      console.error('facts/godot3.json.gz is out of date: run node tools/build-godot3.mjs');
      process.exit(1);
    }
    console.error('facts/godot3.json.gz is current');
    return;
  }
  writeFileSync(GODOT3_PATH, gz);
  const members = Object.values(data.classes).reduce((n, c) => n + (c.m?.length ?? 0) + (c.p?.length ?? 0) + (c.s?.length ?? 0) + (c.c?.length ?? 0), 0);
  console.error(`wrote ${Object.keys(data.classes).length} classes, ${members} names, ${(gz.length / 1024).toFixed(0)} KB gzipped, sha256 ${sha(gz).slice(0, 12)}, commit ${data.commit.slice(0, 10)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
