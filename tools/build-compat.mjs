#!/usr/bin/env node
// Build skills/unslop-godot/facts/compat_classes.json from the engine's own source.
// It holds two kinds of name that Godot 4 keeps for projects made before a rename.
//
// 1. Classes. Godot 4 still creates some Godot 3 class names when it loads a scene or a resource:
// the engine registers each one as an alias with
//     ClassDB::add_compatibility_class("KinematicBody2D", "CharacterBody2D");
// A `.tscn` that says `type="KinematicBody2D"` therefore loads, and the node comes up as a
// CharacterBody2D (measured on 4.2.2, docs/phase0.md). A name without an alias becomes a
// plain Node and the engine says "cannot be created. A placeholder will be created instead."
// The rule that points at the old name has to know which of the two it is. Only a handful of
// files carry these calls (register_*types.cpp), so those are read one by one.
//
// 2. Properties. A class that renamed a property can keep taking the old name when a script sets
// it (`material.flags_unshaded = true` still works on a StandardMaterial3D). The class reference
// does not list these names; they live in a `_set` override of the class (tools/lib/compat-setters.mjs).
// Those files are everywhere in scene/ and modules/, so this checks out the C++ folders of each
// tag into a cache folder of their own.
//
// One tag per minor version, from the clones the other generators use.
//
//   node tools/build-compat.mjs [--tags a,b | tag ...] [--out dir]
//   default: the last stable tag of every minor in tools/data/stable-tags.json

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSetters } from './lib/compat-setters.mjs';
import { CODE_PATTERNS, EngineSource, cacheRoot } from './lib/engine-source.mjs';
import { lastOfEachMinor, parseBuildArgs, readStableTags } from './lib/tags.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FACTS = join(ROOT, 'skills', 'unslop-godot', 'facts');
const REGISTER_FILES = /register[a-z_]*types\.cpp$/;
const CODE_FILES = /\.(cpp|inc)$/;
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

/** `{ Class: { name: { set, get, to } } }` for a list of `{ text }` files: the names of one version. */
export function parseCompatSetters(files) {
  const found = {};
  for (const { text } of files) {
    for (const [cls, names] of Object.entries(parseSetters(text))) Object.assign((found[cls] ??= {}), names);
  }
  return found;
}

const minorOf = (tag) => /^(\d+\.\d+)/.exec(tag)[1];
const sortedKeys = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));

/** Read the compatibility names of every tag and write compat_classes.json into `out`. */
export function writeCompat({
  tags = lastOfEachMinor(readStableTags()),
  out = FACTS,
  source = new EngineSource(),
  code = new EngineSource(join(cacheRoot(), 'godot-code'), { patterns: CODE_PATTERNS }),
  log = () => {},
} = {}) {
  source.ensureRepo();
  const classes = {};
  const setters = {};
  const versions = [];
  const tagged = {};
  for (const tag of tags) {
    const commit = source.fetchTag(tag);
    const minor = minorOf(tag);
    const map = parseCompat(source.readMatching(tag, REGISTER_FILES));
    code.checkout(tag);
    const found = parseCompatSetters(code.readCheckedOut(CODE_FILES));
    versions.push(minor);
    tagged[minor] = { tag, commit };
    for (const [from, to] of map) ((classes[from] ??= {})[to] ??= []).push(minor);
    let count = 0;
    for (const [cls, names] of Object.entries(found)) {
      for (const [name, info] of Object.entries(names)) {
        const entry = ((setters[cls] ??= {})[name] ??= {});
        if (info.set) (entry.set ??= []).push(minor);
        if (info.get) (entry.get ??= []).push(minor);
        if (info.to) entry.to = info.to;
        count++;
      }
    }
    log(`${tag}: ${map.size} aliases, ${count} property names`);
  }
  const sorted = sortedKeys(classes);
  const setterNames = sortedKeys(Object.fromEntries(Object.entries(setters).map(([cls, names]) => [cls, sortedKeys(names)])));
  const file = join(out, 'compat_classes.json');
  mkdirSync(out, { recursive: true });
  writeFileSync(file, `${JSON.stringify({
    schema: 2,
    about: 'Names the engine still takes for old projects, by minor version. classes: class names created through ClassDB::add_compatibility_class (the register_*types.cpp files). setters: property names a class still takes when a script sets (set) or reads (get) them, from its _set and _get overrides behind DISABLE_DEPRECATED, with the property a table of renames sends it to (to).',
    versions,
    tags: tagged,
    classes: sorted,
    setters: setterNames,
  }, null, 1)}\n`);
  return { file, names: Object.keys(sorted).length, setters: Object.values(setterNames).reduce((n, names) => n + Object.keys(names).length, 0) };
}

async function main() {
  const opts = parseBuildArgs(process.argv.slice(2));
  const { file, names, setters } = writeCompat({ tags: opts.tags ?? undefined, out: opts.out ?? FACTS, log: console.log });
  console.log(`wrote ${file}: ${names} class names, ${setters} property names`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
