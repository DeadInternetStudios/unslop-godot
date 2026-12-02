#!/usr/bin/env node
// Build skills/unslop-godot/facts/ from the engine's own class reference.
//
//   node tools/build-facts.mjs                 every tag in tools/data/stable-tags.json
//   node tools/build-facts.mjs --tags 4.2-stable,4.3-stable --out /tmp/facts
//
// Nothing here is typed in by hand: every symbol, signature and deprecation
// comes from doc/classes/*.xml (and the module and platform doc folders) at a
// git tag of godotengine/godot. A symbol is stored as runs over the ordered
// version list, so gaps (removed, later re-added) and members that move to a
// base class stay visible.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { compatCounts, readAllClasses } from './lib/class-docs.mjs';
import { EngineSource } from './lib/engine-source.mjs';
import { readStableTags } from './lib/tags.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

export const STABLE_TAGS = readStableTags();

const KINDS = ['methods', 'props', 'signals', 'consts', 'annotations'];
const KEY_OF = { methods: 'm', props: 'p', signals: 's', consts: 'c', annotations: 'a' };

function trim(arr) {
  const out = arr.slice();
  while (out.length > 2 && (out[out.length - 1] === '' || out[out.length - 1] === undefined)) out.pop();
  return out;
}

function encode(kind, v) {
  switch (kind) {
    case 'methods': return trim([v.ret, v.params, v.flags, v.deprecated ?? '', v.experimental ?? '']);
    case 'props': return trim([v.type, v.setter, v.getter, v.enumName, v.deprecated ?? '', v.experimental ?? '']);
    case 'signals': return trim([v.params, v.deprecated ?? '', v.experimental ?? '']).slice(0, 3);
    case 'consts': return trim([v.value, v.enumName, v.deprecated ?? '', v.experimental ?? '']);
    case 'annotations': return trim([v.params, v.flags, v.deprecated ?? '']);
    default: throw new Error(kind);
  }
}

/** Runs of identical values over consecutive version indexes. */
class Runs {
  constructor() { this.list = []; }
  add(index, value) {
    const key = JSON.stringify(value);
    const last = this.list[this.list.length - 1];
    if (last && last.to === index - 1 && last.key === key) last.to = index;
    else this.list.push({ from: index, to: index, key, value });
  }
  out() { return this.list.map((r) => [r.from, r.to, r.value]); }
}

function minorOf(label) {
  return label.split('.').slice(0, 2).join('.');
}

/**
 * Hash of the generator's own files. The manifest carries it instead of a git commit, so
 * rebuilding the facts after any unrelated commit gives the same bytes, and editing the
 * generator without rebuilding is visible.
 */
export function generatorHash() {
  const files = ['tools/build-facts.mjs', ...readdirSync(join(ROOT, 'tools', 'lib')).sort().map((f) => `tools/lib/${f}`)];
  const h = createHash('sha256');
  for (const f of files) h.update(f).update('\0').update(readFileSync(join(ROOT, f)));
  return h.digest('hex').slice(0, 12);
}

function parseArgs(argv) {
  const opts = { tags: STABLE_TAGS, out: join(ROOT, 'skills/unslop-godot/facts'), src: undefined, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tags') opts.tags = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--out') opts.out = resolve(argv[++i]);
    else if (a === '--src') opts.src = resolve(argv[++i]);
    else if (a === '--quiet') opts.quiet = true;
    else throw new Error(`unknown option ${a}`);
  }
  return opts;
}

export function buildFacts({ tags, src, log = () => {} }) {
  const engine = src ? new EngineSource(src) : new EngineSource();
  const versions = [];
  const classes = new Map();
  const sourceCommits = {};
  const counts = [];
  const problems = [];

  tags.forEach((tag, index) => {
    const started = Date.now();
    const commit = engine.checkout(tag);
    const label = tag.replace(/-stable$/, '');
    versions.push({ id: label, tag, minor: minorOf(label) });
    sourceCommits[tag] = commit;

    const { classes: docs, problems: readProblems } = readAllClasses(engine.dir, engine.docDirs());
    for (const p of readProblems) problems.push(`${label}: ${p}`);
    const compat = compatCounts(docs);
    counts.push({ version: label, classes: docs.size, symbols: compat.symbols, deprecated: compat.deprecated });

    for (const rec of docs.values()) {
      let slot = classes.get(rec.name);
      if (!slot) {
        slot = { state: new Runs(), m: new Map(), p: new Map(), s: new Map(), c: new Map(), a: new Map() };
        classes.set(rec.name, slot);
      }
      const state = [rec.inherits];
      if (rec.deprecated !== undefined || rec.origin !== 'core') state.push(rec.deprecated ?? '');
      if (rec.origin !== 'core') state.push(rec.origin);
      slot.state.add(index, state);
      for (const kind of KINDS) {
        const bucket = slot[KEY_OF[kind]];
        for (const [name, value] of rec[kind]) {
          let runs = bucket.get(name);
          if (!runs) { runs = new Runs(); bucket.set(name, runs); }
          runs.add(index, encode(kind, value));
        }
      }
    }
    log(`${tag}: ${docs.size} classes, ${compat.symbols} symbols, ${compat.deprecated} deprecated (${Date.now() - started} ms)`);
  });

  const out = {};
  for (const name of [...classes.keys()].sort()) {
    const slot = classes.get(name);
    const rec = { r: slot.state.out() };
    for (const key of ['m', 'p', 's', 'c', 'a']) {
      if (slot[key].size === 0) continue;
      const bucket = {};
      for (const member of [...slot[key].keys()].sort()) bucket[member] = slot[key].get(member).out();
      rec[key] = bucket;
    }
    out[name] = rec;
  }
  return { versions, classes: out, sourceCommits, counts, problems };
}

/** Build the facts for `tags` and write symbols.json.gz and manifest.json into `out`. */
export function writeFacts({ tags, out, src, log = () => {} }) {
  const built = buildFacts({ tags, src, log });

  const data = { schema: 1, versions: built.versions, classes: built.classes };
  const json = JSON.stringify(data);
  const gz = gzipSync(Buffer.from(json), { level: 9 });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'symbols.json.gz'), gz);

  const manifest = {
    schema: 1,
    source: 'https://github.com/godotengine/godot',
    generator: 'tools/build-facts.mjs',
    generatorHash: generatorHash(),
    versions: built.versions,
    sourceCommits: built.sourceCommits,
    counts: built.counts,
    symbols: {
      file: 'symbols.json.gz',
      bytesJson: Buffer.byteLength(json),
      bytesGzip: gz.length,
      sha256: createHash('sha256').update(gz).digest('hex'),
      classes: Object.keys(built.classes).length,
    },
  };
  writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { classes: Object.keys(built.classes).length, bytesJson: Buffer.byteLength(json), bytesGzip: gz.length, problems: built.problems };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const log = opts.quiet ? () => {} : (m) => console.error(m);
  const result = writeFacts({ tags: opts.tags, out: opts.out, src: opts.src, log });
  for (const p of result.problems) console.error(`problem: ${p}`);
  console.error(`wrote ${result.classes} classes, ${(result.bytesJson / 1024).toFixed(0)} KB json, ${(result.bytesGzip / 1024).toFixed(0)} KB gzipped, to ${opts.out}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
