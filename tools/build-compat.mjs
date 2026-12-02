#!/usr/bin/env node
// Build skills/unslop-godot/facts/compat_classes.json from the engine's own source.
//
// Godot 4 still creates some Godot 3 class names when it loads a scene or a resource:
// the engine registers each one as an alias with
//     ClassDB::add_compatibility_class("KinematicBody2D", "CharacterBody2D");
// A `.tscn` that says `type="KinematicBody2D"` therefore loads, and the node comes up as a
// CharacterBody2D (measured on 4.2.2, docs/phase0.md). A name without an alias becomes a
// plain Node and the engine says "cannot be created. A placeholder will be created instead."
// The rule that points at the old name has to know which of the two it is.
//
// Only a handful of files carry these calls (register_*types.cpp), so this reads those, one
// tag per minor version, from the same sparse clone the other generators use.
//
//   node tools/build-compat.mjs [--tags a,b | tag ...] [--out dir]
//   default: the last stable tag of every minor in tools/data/stable-tags.json

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EngineSource } from './lib/engine-source.mjs';
import { lastOfEachMinor, parseBuildArgs, readStableTags } from './lib/tags.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FACTS = join(ROOT, 'skills', 'unslop-godot', 'facts');
const REGISTER_FILES = /register[a-z_]*types\.cpp$/;
const CALL = /^\s*ClassDB::add_compatibility_class\(\s*"([A-Za-z0-9_]+)"\s*,\s*"([A-Za-z0-9_]+)"\s*\)\s*;/;

export function parseCompat(files) {
  const found = new Map();
  for (const { text } of files) {
    for (const line of text.split('\n')) {
      const m = CALL.exec(line);
      if (m) found.set(m[1], m[2]);
    }
  }
  return found;
}

const minorOf = (tag) => /^(\d+\.\d+)/.exec(tag)[1];

/** Read the compatibility aliases of every tag and write compat_classes.json into `out`. */
export function writeCompat({ tags = lastOfEachMinor(readStableTags()), out = FACTS, source = new EngineSource(), log = () => {} } = {}) {
  source.ensureRepo();
  const classes = {};
  const versions = [];
  const tagged = {};
  for (const tag of tags) {
    const commit = source.fetchTag(tag);
    const minor = minorOf(tag);
    const map = parseCompat(source.readMatching(tag, REGISTER_FILES));
    versions.push(minor);
    tagged[minor] = { tag, commit };
    for (const [from, to] of map) ((classes[from] ??= {})[to] ??= []).push(minor);
    log(`${tag}: ${map.size} aliases`);
  }
  const sorted = Object.fromEntries(Object.keys(classes).sort().map((k) => [k, classes[k]]));
  const file = join(out, 'compat_classes.json');
  mkdirSync(out, { recursive: true });
  writeFileSync(file, `${JSON.stringify({
    schema: 1,
    about: 'Class names the engine still creates through ClassDB::add_compatibility_class, by minor version. Read from the register_*types.cpp files of each tag.',
    versions,
    tags: tagged,
    classes: sorted,
  }, null, 1)}\n`);
  return { file, names: Object.keys(sorted).length };
}

async function main() {
  const opts = parseBuildArgs(process.argv.slice(2));
  const { file, names } = writeCompat({ tags: opts.tags ?? undefined, out: opts.out ?? FACTS, log: console.log });
  console.log(`wrote ${file}: ${names} names`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
