#!/usr/bin/env node
// Keeps the facts up to date with the engine. When godotengine/godot gets a stable tag the facts
// do not cover, this finds it, rebuilds everything that depends on the tag list, and writes the
// text of the pull request. Nothing is edited by hand.
//
//   node tools/watch.mjs check [--remote-file F]
//       Lists stable tags the facts lack. Exit 0 when there are none, 10 when there are.
//   node tools/watch.mjs update [--tags a,b] [--dry-run] [--body F] [--remote-file F]
//       Adds the new tags to tools/data/stable-tags.json and rebuilds the facts, the version
//       cheat sheet and the engine rows CI downloads. Nothing is written if a generator fails.
//   node tools/watch.mjs simulate <tag> [--keep] [--show-body]
//       Pretends <tag> has just appeared: removes it (and what was built from it) from a copy,
//       runs the same update, and compares every rebuilt file with the committed one.
//       Exit 0 when all are equal. This is the proof that no committed fact was edited by hand.
//
// Inside GitHub Actions the commands also write their results (new, tags, changed, title, branch)
// to $GITHUB_OUTPUT.
//
// What it cannot do: facts/runtime.json comes from running the engine. A new minor version needs
// `node tools/build-runtime.mjs` with that binary, and the pull request text says so.

import { createHash } from 'node:crypto';
import {
  appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import { Facts } from '../skills/unslop-godot/scripts/lib/facts.mjs';
import { writeCompat } from './build-compat.mjs';
import { writeFacts } from './build-facts.mjs';
import { writeRenames } from './build-renames.mjs';
import { buildSheet, SHEET_PATH } from './build-versions.mjs';
import { writeWarnings } from './build-warnings.mjs';
import { listRemoteTags } from './lib/engine-source.mjs';
import {
  compareTags, compareWithRemote, lastOfEachMinor, newestTag, parseLsRemote, parseTag, readStableTags, sortTags, TAGS_FILE, writeStableTags,
} from './lib/tags.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
export const FACTS_DIR = join(ROOT, 'skills', 'unslop-godot', 'facts');
export const ENGINES_FILE = join(HERE, 'data', 'engines.json');
export const ENGINE_BUILDS = 'https://github.com/godotengine/godot-builds/releases/download';

/** The files in the facts folder that come from the tag list. Everything else there is measured or hand-kept. */
export const GENERATED = ['symbols.json.gz', 'manifest.json', 'warnings.json', 'compat_classes.json', 'renames_3to4.json'];

const label = (tag) => tag.replace(/-stable$/, '');

export const defaultDeps = {
  listRemote: () => listRemoteTags(),
  fetchText: async (url, wait = delay) => {
    // A missing download used to look like a changed engine row in CI.
    // Retry transport errors and temporary server failures, never bad checksums.
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
        if (response.ok) return await response.text();
      } catch (error) {
        if (attempt === 2) throw new Error(`${url}: ${error.message}`, { cause: error });
      }
      if (response && !response.ok) {
        await response.body?.cancel();
        if (attempt === 2 || ![408, 500, 502, 503, 504].includes(response.status)) {
          throw new Error(`${url}: ${response.status}`);
        }
      }
      await wait(1000 * (attempt + 1));
    }
  },
  writeFacts,
  writeWarnings,
  writeCompat,
  writeRenames,
  loadFacts: (dir) => Facts.load({ dir }),
  buildSheet,
};

// ---- engine rows ------------------------------------------------------------------------------

export function readEngines(file = ENGINES_FILE) {
  if (!existsSync(file)) return { about: '', from: '0.0', engines: [] };
  const data = JSON.parse(readFileSync(file, 'utf8'));
  return { about: data.about ?? '', from: data.from ?? '0.0', engines: data.engines ?? [] };
}

export function writeEngines(file, { about, from, engines }) {
  writeFileSync(file, `${JSON.stringify({ about, from, engines }, null, 1)}\n`);
}

/** The row for the Linux build of `tag`, from the text of that release's SHA512-SUMS.txt; null when it is not listed. */
export function engineRow(tag, sums) {
  const asset = `Godot_v${tag}_linux.x86_64.zip`;
  for (const line of String(sums).split('\n')) {
    const m = /^([0-9a-f]{128})\s+\*?(\S+)$/.exec(line.trim());
    if (m && m[2] === asset) return { minor: parseTag(tag)?.minor ?? /^\d+\.\d+/.exec(tag)[0], tag, asset, sha512: m[1] };
  }
  return null;
}

const minorKey = (minor) => minor.split('.').map(Number);
const byMinor = (a, b) => minorKey(a.minor)[0] - minorKey(b.minor)[0] || minorKey(a.minor)[1] - minorKey(b.minor)[1];
/** A row is older than `tag` when it holds a prerelease (not a stable tag at all) or an earlier stable tag. */
const olderThan = (row, tag) => !parseTag(row.tag) || compareTags(row.tag, tag) < 0;

/**
 * The engine rows after `fresh` tags arrived: a newer tag of a minor replaces that minor's row (a
 * prerelease row too), and a minor without a row gets one unless it is older than `from`.
 * `fetchText` reads the release's SHA512-SUMS.txt.
 */
export async function updateEngines(rows, fresh, fetchText, from = '0.0') {
  let next = rows.map((r) => ({ ...r }));
  const changed = [];
  const problems = [];
  for (const tag of sortTags(fresh)) {
    const { minor } = parseTag(tag);
    const at = next.findIndex((r) => r.minor === minor);
    if (at >= 0 && !olderThan(next[at], tag)) continue;
    if (at < 0 && byMinor({ minor }, { minor: from }) < 0) continue; // older than the oldest minor CI runs
    let row = null;
    try {
      row = engineRow(tag, await fetchText(`${ENGINE_BUILDS}/${tag}/SHA512-SUMS.txt`));
      if (!row) problems.push(`${tag}: no Linux build in its SHA512-SUMS.txt`);
    } catch (e) {
      problems.push(`${tag}: ${e.message}`);
    }
    if (!row) continue;
    next = next.filter((r) => r.minor !== minor).concat(row).sort(byMinor);
    changed.push(tag);
  }
  return { rows: next, changed, problems };
}

// ---- the pull request text --------------------------------------------------------------------

/** The text of the pull request, from the facts as rebuilt. */
export function prBody({ fresh, ignored = [], knownBefore, manifest, enginesChanged = [], problems = [] }) {
  const fmt = (n) => n.toLocaleString('en-US');
  const delta = (now, before) => (before === undefined ? '' : ` (${now - before >= 0 ? '+' : '−'}${fmt(Math.abs(now - before))})`);
  const counts = manifest.counts;
  const rows = fresh.map((tag) => {
    const i = counts.findIndex((c) => c.version === label(tag));
    const c = counts[i];
    const p = counts[i - 1];
    return c ? `| ${c.version} | ${fmt(c.classes)}${delta(c.classes, p?.classes)} | ${fmt(c.symbols)}${delta(c.symbols, p?.symbols)} | ${fmt(c.deprecated)}${delta(c.deprecated, p?.deprecated)} |` : null;
  }).filter(Boolean);
  const minorsBefore = new Set(knownBefore.map((t) => parseTag(t).minor));
  const newMinors = [...new Set(fresh.map((t) => parseTag(t).minor))].filter((m) => !minorsBefore.has(m));

  const lines = [];
  lines.push(`The engine's repository has new stable tags: ${fresh.join(', ')}.`, '');
  lines.push('`node tools/watch.mjs update` found them, rebuilt everything that depends on the tag list and wrote this text. No file was edited by hand.', '');
  if (rows.length) {
    lines.push('| Version | Classes | Symbols | Deprecated |', '| --- | --- | --- | --- |', ...rows, '');
  }
  lines.push('Rebuilt:');
  lines.push('- `tools/data/stable-tags.json`');
  lines.push('- `skills/unslop-godot/facts/symbols.json.gz` and `manifest.json` (every tag)');
  lines.push('- `skills/unslop-godot/facts/warnings.json` and `compat_classes.json` (the last tag of each minor)');
  lines.push('- `skills/unslop-godot/facts/renames_3to4.json` (the newest tag)');
  lines.push('- `skills/unslop-godot/references/version-cheatsheet.md`');
  if (enginesChanged.length) lines.push(`- \`tools/data/engines.json\`: ${enginesChanged.join(', ')}`);
  lines.push('');
  lines.push('A person still has to:');
  lines.push('- Run `npm test` and read what fails. A failing facts test usually means the new version changed something a rule relied on.');
  for (const minor of newMinors) {
    lines.push(`- Measure ${minor}. \`facts/runtime.json\` comes from running the engine, which this tool does not do: \`node tools/build-runtime.mjs\` with a ${minor} binary.`);
    lines.push(`- Check \`SYNTAX_SINCE\` in \`skills/unslop-godot/scripts/lib/rules/v-syntax.mjs\` for syntax that ${minor} added, and add a ${minor} row to the message table in \`docs/phase0.md\`.`);
  }
  if (problems.length) {
    lines.push('', 'Not done:');
    for (const p of problems) lines.push(`- ${p}`);
  }
  if (ignored.length) {
    lines.push('', `Stable tags of another major version were left alone, because the generators only know how to read 4.x: ${ignored.join(', ')}.`);
  }
  return `${lines.join('\n')}\n`;
}

// ---- check ------------------------------------------------------------------------------------

export function check({ tagsFile = TAGS_FILE, remoteText }) {
  const known = readStableTags(tagsFile);
  return { known, ...compareWithRemote(known, parseLsRemote(remoteText)) };
}

// ---- update -----------------------------------------------------------------------------------

/**
 * Add the stable tags the facts lack and rebuild what depends on them. The rebuild happens in a
 * temporary copy of the facts folder and is copied over only when every generator finished.
 *
 * `explicit` names the tags (skipping the remote); `remoteNames` replaces the remote's list.
 */
export async function update({
  tagsFile = TAGS_FILE, factsDir = FACTS_DIR, sheetFile = SHEET_PATH, enginesFile = ENGINES_FILE,
  explicit = null, remoteNames = null, dryRun = false, deps = defaultDeps, log = () => {},
}) {
  const known = readStableTags(tagsFile);
  let fresh;
  let ignored = [];
  if (explicit) {
    fresh = sortTags(explicit).filter((t) => !known.includes(t));
  } else {
    ({ fresh, ignored } = compareWithRemote(known, remoteNames ?? parseLsRemote(deps.listRemote())));
  }
  if (!fresh.length) return { changed: false, fresh, ignored, files: [], body: '' };

  const tags = sortTags([...known, ...fresh]);
  const minors = lastOfEachMinor(tags);
  const staging = mkdtempSync(join(tmpdir(), 'unslop-godot-watch-'));
  try {
    const work = join(staging, 'facts');
    cpSync(factsDir, work, { recursive: true });
    // The copy starts without the generated files, so a generator that skips one is caught
    // and an old file is never published as if it had been rebuilt.
    for (const name of GENERATED) rmSync(join(work, name), { force: true });
    const wrote = (generator, files) => {
      for (const f of files) if (!existsSync(join(work, f))) throw new Error(`${generator} did not write ${f}`);
    };
    log(`rebuilding for ${tags.length} tags (${fresh.length} new: ${fresh.join(', ')})`);
    deps.writeFacts({ tags, out: work, log });
    wrote('tools/build-facts.mjs', ['symbols.json.gz', 'manifest.json']);
    deps.writeWarnings({ tags: minors, out: work, log });
    wrote('tools/build-warnings.mjs', ['warnings.json']);
    deps.writeCompat({ tags: minors, out: work, log });
    wrote('tools/build-compat.mjs', ['compat_classes.json']);
    deps.writeRenames({ tag: newestTag(tags), out: work });
    wrote('tools/build-renames.mjs', ['renames_3to4.json']);
    const sheet = deps.buildSheet(deps.loadFacts(work));
    const engines = readEngines(enginesFile);
    const rows = await updateEngines(engines.engines, fresh, deps.fetchText, engines.from);

    const manifest = JSON.parse(readFileSync(join(work, 'manifest.json'), 'utf8'));
    const body = prBody({ fresh, ignored, knownBefore: known, manifest, enginesChanged: rows.changed, problems: rows.problems });
    const files = [tagsFile, ...GENERATED.map((n) => join(factsDir, n)), sheetFile];
    if (rows.changed.length) files.push(enginesFile);
    if (!dryRun) {
      for (const name of GENERATED) copyFileSync(join(work, name), join(factsDir, name));
      mkdirSync(dirname(sheetFile), { recursive: true });
      writeFileSync(sheetFile, sheet);
      if (rows.changed.length) writeEngines(enginesFile, { ...engines, engines: rows.rows });
      writeStableTags(tags, tagsFile);
    }
    return { changed: !dryRun, fresh, ignored, files, body, enginesChanged: rows.changed, problems: rows.problems };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

// ---- simulate ---------------------------------------------------------------------------------

// Node builds can ship different zlib encoders. Verify each archive against its
// own manifest before comparing the JSON bytes and every other manifest field.
function checkedSymbols(dir) {
  const archive = join(dir, 'symbols.json.gz');
  const file = join(dir, 'manifest.json');
  if (!existsSync(archive) || !existsSync(file)) return null;
  const gzip = readFileSync(archive);
  const raw = readFileSync(file, 'utf8');
  let json, manifest;
  try {
    json = gunzipSync(gzip);
    manifest = JSON.parse(raw);
  } catch {
    return null;
  }
  const symbols = manifest?.symbols;
  if (symbols?.file !== 'symbols.json.gz' || symbols.bytesJson !== json.length || symbols.bytesGzip !== gzip.length ||
      symbols.sha256 !== createHash('sha256').update(gzip).digest('hex') || raw !== `${JSON.stringify(manifest, null, 2)}\n`) return null;
  symbols.sha256 = null;
  symbols.bytesGzip = null;
  return { json, metadata: JSON.stringify(manifest) };
}

/**
 * Pretend `tag` has just appeared and run the update on a copy that never had it. Every file the
 * update writes must match the committed bytes, allowing only a verified change in gzip encoding.
 */
export async function simulate({
  tag, tagsFile = TAGS_FILE, factsDir = FACTS_DIR, sheetFile = SHEET_PATH, enginesFile = ENGINES_FILE,
  deps = defaultDeps, keep = false, log = () => {},
}) {
  const all = readStableTags(tagsFile);
  if (!all.includes(tag)) throw new Error(`${tag} is not in ${tagsFile}, so there is nothing to pretend about`);
  const work = mkdtempSync(join(tmpdir(), 'unslop-godot-simulate-'));
  try {
    const copy = { facts: join(work, 'facts'), tags: join(work, 'stable-tags.json'), sheet: join(work, 'version-cheatsheet.md'), engines: join(work, 'engines.json') };
    cpSync(factsDir, copy.facts, { recursive: true });
    for (const name of GENERATED) rmSync(join(copy.facts, name), { force: true });
    writeStableTags(all.filter((t) => t !== tag), copy.tags);
    const engines = readEngines(enginesFile);
    writeEngines(copy.engines, { ...engines, engines: engines.engines.filter((r) => r.tag !== tag) });

    log(`${tag} removed from a copy of the tag list: ${all.length - 1} tags left, the facts built from it deleted`);
    const result = await update({
      tagsFile: copy.tags, factsDir: copy.facts, sheetFile: copy.sheet, enginesFile: copy.engines, remoteNames: all, deps, log,
    });
    for (const problem of result.problems) log(`Could not rebuild the engine row for ${problem}`);

    const pairs = [
      [copy.tags, tagsFile],
      ...GENERATED.map((n) => [join(copy.facts, n), join(factsDir, n)]),
      [copy.sheet, sheetFile],
      [copy.engines, enginesFile],
    ];
    const compared = pairs.map(([made, committed]) => {
      const a = existsSync(made) ? readFileSync(made) : null;
      const b = existsSync(committed) ? readFileSync(committed) : null;
      return { file: committed, bytes: a?.length ?? 0, equal: a !== null && b !== null && a.equals(b) };
    });
    const archive = compared.find((c) => c.file === join(factsDir, 'symbols.json.gz'));
    const manifest = compared.find((c) => c.file === join(factsDir, 'manifest.json'));
    if (!archive.equal && !manifest.equal) {
      const made = checkedSymbols(copy.facts);
      const committed = checkedSymbols(factsDir);
      if (made && committed && made.json.equals(committed.json) && made.metadata === committed.metadata) {
        archive.equal = manifest.equal = true;
        archive.reencoded = manifest.reencoded = true;
      }
    }
    return { tag, equal: compared.every((c) => c.equal), compared, body: result.body, kept: keep ? work : null };
  } finally {
    if (!keep) rmSync(work, { recursive: true, force: true });
  }
}

// ---- command line -----------------------------------------------------------------------------

function parse(argv) {
  const opts = { command: argv[0], rest: [], flags: new Set(), values: {} };
  const takesValue = new Set(['--tags', '--body', '--remote-file']);
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (takesValue.has(a)) {
      if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`);
      opts.values[a] = argv[++i];
    } else if (a.startsWith('--')) opts.flags.add(a);
    else opts.rest.push(a);
  }
  return opts;
}

function githubOutput(pairs) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  appendFileSync(file, `${Object.entries(pairs).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
}

const USAGE = 'usage: node tools/watch.mjs check | update | simulate <tag>   (see the top of tools/watch.mjs)';

/** `paths` swaps the committed files for others (tagsFile, factsDir, sheetFile, enginesFile); the tests use it. */
export async function main(argv, { out = (s) => process.stdout.write(`${s}\n`), deps = defaultDeps, paths = {} } = {}) {
  const o = parse(argv);
  const remoteText = () => (o.values['--remote-file'] ? readFileSync(o.values['--remote-file'], 'utf8') : deps.listRemote());
  const depsHere = o.values['--remote-file'] ? { ...deps, listRemote: remoteText } : deps;
  if (o.command === 'check') {
    const r = check({ tagsFile: paths.tagsFile, remoteText: remoteText() });
    out(`the facts cover ${r.known.length} stable tags, newest ${newestTag(r.known)}`);
    if (r.ignored.length) out(`left alone (another major version): ${r.ignored.join(', ')}`);
    githubOutput({ new: r.fresh.length ? 'true' : 'false', tags: r.fresh.join(',') });
    if (!r.fresh.length) {
      out('nothing new on the engine\'s repository');
      return 0;
    }
    out(`new stable tags: ${r.fresh.join(', ')}`);
    return 10;
  }
  if (o.command === 'update') {
    const explicit = o.values['--tags'] ? o.values['--tags'].split(',').map((t) => t.trim()).filter(Boolean) : null;
    const r = await update({ ...paths, explicit, dryRun: o.flags.has('--dry-run'), deps: depsHere, log: (m) => out(m) });
    if (!r.fresh.length) {
      out('nothing to do: the facts already cover every stable tag');
      githubOutput({ changed: 'false' });
      return 0;
    }
    if (o.values['--body']) writeFileSync(o.values['--body'], r.body);
    out(`${r.changed ? 'rebuilt' : 'would rebuild'}:`);
    for (const f of r.files) out(`  ${f.replace(`${ROOT}/`, '')}`);
    for (const p of r.problems) out(`not done: ${p}`);
    const tagsText = r.fresh.join(', ');
    githubOutput({
      changed: r.changed ? 'true' : 'false',
      title: `Godot ${r.fresh.map(label).join(', ')}: rebuild the facts`,
      branch: `godot-watch/${r.fresh.map(label).join('-')}`,
      tags: r.fresh.join(','),
    });
    out(`${tagsText}: done${o.values['--body'] ? `; pull request text in ${o.values['--body']}` : ''}`);
    return 0;
  }
  if (o.command === 'simulate') {
    const tag = o.rest[0];
    if (!tag) {
      out(USAGE);
      return 2;
    }
    const r = await simulate({ ...paths, tag, deps, keep: o.flags.has('--keep'), log: (m) => out(m) });
    for (const c of r.compared) {
      const status = c.reencoded ? 'reencoded' : c.equal ? 'equal    ' : 'DIFFERENT';
      out(`  ${status}  ${c.file.replace(`${ROOT}/`, '')}  (${c.bytes} bytes rebuilt)`);
    }
    if (r.kept) out(`kept: ${r.kept}`);
    if (!r.equal) out(`${tag}: the rebuilt files differ from the committed ones`);
    else if (r.compared.some((c) => c.reencoded)) out(`${tag}: all facts match, only the gzip encoding differs`);
    else out(`${tag}: every rebuilt file is byte for byte the committed one`);
    if (o.flags.has('--show-body')) out(`\n${r.body}`);
    return r.equal ? 0 : 1;
  }
  out(USAGE);
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    console.error(`watch: ${e.message}`);
    process.exitCode = 2;
  }
}
