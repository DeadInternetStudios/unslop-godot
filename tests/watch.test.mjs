// The maintenance machine: finding stable tags the facts lack, rebuilding what depends on them,
// and proving that rebuilding gives back the committed files. The generators are replaced by
// small fakes here, so nothing reads the network or the engine's source.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { ENGINES_FILE, GENERATED, defaultDeps, engineRow, main, prBody, readEngines, simulate, update, updateEngines } from '../tools/watch.mjs';
import {
  compareTags, compareWithRemote, lastOfEachMinor, newestTag, parseBuildArgs, parseLsRemote, parseTag, readStableTags, sortTags, writeStableTags,
} from '../tools/lib/tags.mjs';
import { SKILL } from './helpers.mjs';

// Inside Actions this variable names the step's output file; a test must not write to it.
delete process.env.GITHUB_OUTPUT;

const scratch = [];
const tempDir = (name) => {
  const dir = mkdtempSync(join(tmpdir(), `unslop-godot-test-${name}-`));
  scratch.push(dir);
  return dir;
};
after(() => { for (const dir of scratch) rmSync(dir, { recursive: true, force: true }); });

const FACTS = join(SKILL, 'facts');

// ---- the tag list ------------------------------------------------------------------------------

test('a stable tag is read as major, minor and patch, and nothing else counts as one', () => {
  assert.deepEqual(parseTag('4.3-stable'), { tag: '4.3-stable', id: '4.3', minor: '4.3', parts: [4, 3, 0] });
  assert.deepEqual(parseTag('4.0.4-stable').parts, [4, 0, 4]);
  assert.equal(parseTag('4.10.2-stable').minor, '4.10');
  for (const not of ['4.8-rc1', '4.8-beta2', '4.8-dev1', '3.6-stable', '5.0-stable', '4.3', 'stable', '4.3.1.2-stable', '']) {
    assert.equal(parseTag(not), null, not);
  }
});

test('tags sort by number, so 4.10 comes after 4.9', () => {
  const sorted = sortTags(['4.10-stable', '4.9.1-stable', '4.2.2-stable', '4.9-stable', '4.2.2-stable']);
  assert.deepEqual(sorted, ['4.2.2-stable', '4.9-stable', '4.9.1-stable', '4.10-stable']);
  assert.ok(compareTags('4.10-stable', '4.9.9-stable') > 0);
  assert.ok(compareTags('4.3-stable', '4.3.1-stable') < 0);
  assert.throws(() => sortTags(['4.2-stable', '4.3-rc1']), /not a stable 4\.x tag: 4\.3-rc1/);
});

test('the last tag of each minor, and the newest tag', () => {
  const tags = ['4.0-stable', '4.0.1-stable', '4.1-stable', '4.9-stable', '4.9.2-stable', '4.10-stable', '4.10.1-stable', '4.10.2-stable'];
  assert.deepEqual(lastOfEachMinor(tags), ['4.0.1-stable', '4.1-stable', '4.9.2-stable', '4.10.2-stable']);
  assert.equal(newestTag(tags), '4.10.2-stable');
  assert.deepEqual(lastOfEachMinor(['4.2.2-stable', '4.2-stable', '4.2.1-stable']), ['4.2.2-stable'], 'the order given does not matter');
});

const LS_REMOTE = [
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\trefs/tags/3.6-stable',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\trefs/tags/4.7.2-stable',
  'cccccccccccccccccccccccccccccccccccccccc\trefs/tags/4.7.3-stable',
  'dddddddddddddddddddddddddddddddddddddddd\trefs/tags/4.7.3-stable^{}',
  'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee\trefs/tags/4.8-rc1',
  'ffffffffffffffffffffffffffffffffffffffff\trefs/tags/4.8-stable',
  '1111111111111111111111111111111111111111\trefs/tags/5.0-stable',
  '2222222222222222222222222222222222222222\trefs/tags/5.0-stable',
  '3333333333333333333333333333333333333333\trefs/tags/godot-4.2.2-stable',
  'not a line at all',
  '',
].join('\n');

test('git ls-remote output gives tag names; peeled lines and junk are skipped', () => {
  assert.deepEqual(parseLsRemote(LS_REMOTE), [
    '3.6-stable', '4.7.2-stable', '4.7.3-stable', '4.8-rc1', '4.8-stable', '5.0-stable', '5.0-stable', 'godot-4.2.2-stable',
  ]);
  assert.deepEqual(parseLsRemote(''), []);
});

test('what the remote has that the list lacks: new stable 4.x tags, with other majors set aside', () => {
  const r = compareWithRemote(['4.7.2-stable'], parseLsRemote(LS_REMOTE));
  assert.deepEqual(r.fresh, ['4.7.3-stable', '4.8-stable'], 'release candidates and 3.x are not new stable tags');
  assert.deepEqual(r.ignored, ['5.0-stable'], 'a tag of another major version is named, once');
  assert.deepEqual(compareWithRemote(['4.7.2-stable', '4.7.3-stable', '4.8-stable'], parseLsRemote(LS_REMOTE)).fresh, []);
});

test('the shared generator arguments: --tags, bare tags, --out, and a clear error for the rest', () => {
  assert.deepEqual(parseBuildArgs([]), { tags: null, out: null });
  assert.deepEqual(parseBuildArgs(['4.2-stable', '--tags', '4.3-stable, 4.4-stable']).tags, ['4.2-stable', '4.3-stable', '4.4-stable']);
  assert.equal(parseBuildArgs(['--out', 'x']).out, join(process.cwd(), 'x'));
  assert.throws(() => parseBuildArgs(['--out']), /--out needs a folder/);
  assert.throws(() => parseBuildArgs(['--bogus']), /unknown option --bogus/);
});

test('a tag list file without tags is an error that names the file, and a list is read sorted', () => {
  const dir = tempDir('tags');
  for (const body of ['{}', '{"tags": []}', '{"tags": "4.2-stable"}']) {
    const file = join(dir, 'list.json');
    writeFileSync(file, body);
    assert.throws(() => readStableTags(file), new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} has no "tags" list`), body);
  }
  const file = join(dir, 'unsorted.json');
  writeFileSync(file, '{"tags": ["4.3-stable", "4.2.2-stable", "4.2-stable"]}');
  assert.deepEqual(readStableTags(file), ['4.2-stable', '4.2.2-stable', '4.3-stable']);
});

test('the committed facts were built from the committed tag list', () => {
  const list = readStableTags();
  const manifest = JSON.parse(readFileSync(join(FACTS, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.versions.map((v) => v.tag), list, 'manifest.json lists the tags of stable-tags.json, in order');
  assert.deepEqual(list, sortTags(list), 'the list is sorted');
  const minors = lastOfEachMinor(list);
  for (const file of ['warnings.json', 'compat_classes.json']) {
    const data = JSON.parse(readFileSync(join(FACTS, file), 'utf8'));
    assert.deepEqual(Object.values(data.tags).map((t) => t.tag), minors, `${file} is built from the last tag of each minor`);
  }
  const renames = JSON.parse(readFileSync(join(FACTS, 'renames_3to4.json'), 'utf8'));
  assert.equal(renames.tag, newestTag(list), 'the rename tables are from the newest tag');
});

// ---- engine rows --------------------------------------------------------------------------------

const SHA = (n) => String(n).repeat(128).slice(0, 128);
const sumsFor = (tag, n) => `${SHA(n)}  Godot_v${tag}_linux.x86_64.zip\n${SHA(n + 1)}  Godot_v${tag}_mono_linux_x86_64.zip\n${SHA(n + 2)}  Godot_v${tag}_win64.exe.zip\n`;

test('the Linux build is found by its exact file name in the release checksums', () => {
  assert.deepEqual(engineRow('4.8-stable', sumsFor('4.8-stable', 3)), { minor: '4.8', tag: '4.8-stable', asset: 'Godot_v4.8-stable_linux.x86_64.zip', sha512: SHA(3) });
  assert.equal(engineRow('4.8-stable', sumsFor('4.7.2-stable', 3)), null, 'a checksum file for another tag has no row');
  assert.equal(engineRow('4.8-stable', `${SHA(3)}  Godot_v4.8-stable_mono_linux_x86_64.zip\n`), null, 'the Mono build is not the Linux build');
  assert.equal(engineRow('4.8-stable', ''), null);
});

const rows = () => [
  { minor: '4.2', tag: '4.2.2-stable', asset: 'Godot_v4.2.2-stable_linux.x86_64.zip', sha512: SHA(1) },
  { minor: '4.7', tag: '4.7.2-stable', asset: 'Godot_v4.7.2-stable_linux.x86_64.zip', sha512: SHA(2) },
  { minor: '4.8', tag: '4.8-rc1', asset: 'Godot_v4.8-rc1_linux.x86_64.zip', sha512: SHA(3), prerelease: true },
];
const fetcher = (log = []) => async (url) => {
  log.push(url);
  const tag = /download\/([^/]+)\//.exec(url)[1];
  return sumsFor(tag, 5);
};

test('a newer patch replaces its minor\'s row; an older or equal one leaves it alone', async () => {
  const urls = [];
  const r = await updateEngines(rows(), ['4.7.3-stable', '4.7.1-stable', '4.7.2-stable'], fetcher(urls), '4.2');
  assert.deepEqual(r.changed, ['4.7.3-stable']);
  assert.deepEqual(r.problems, [], 'a row found is not also a problem');
  assert.equal(r.rows.find((x) => x.minor === '4.7').tag, '4.7.3-stable');
  assert.equal(r.rows.find((x) => x.minor === '4.7').sha512, SHA(5));
  assert.deepEqual(urls, ['https://github.com/godotengine/godot-builds/releases/download/4.7.3-stable/SHA512-SUMS.txt'], 'nothing is fetched for a tag that changes nothing');
  assert.equal(r.rows.find((x) => x.minor === '4.2').tag, '4.2.2-stable');
});

test('a stable tag replaces a prerelease row, and a new minor adds a row in order', async () => {
  const r = await updateEngines(rows(), ['4.8-stable', '4.9-stable'], fetcher(), '4.2');
  assert.deepEqual(r.rows.map((x) => x.minor), ['4.2', '4.7', '4.8', '4.9']);
  const eight = r.rows.find((x) => x.minor === '4.8');
  assert.equal(eight.tag, '4.8-stable');
  assert.equal('prerelease' in eight, false, 'the prerelease mark goes with the prerelease');
});

test('a minor older than the first row is not added; one between rows is', async () => {
  const none = await updateEngines(rows(), ['4.1.5-stable'], fetcher(), '4.2');
  assert.deepEqual(none.changed, []);
  assert.equal(none.rows.length, 3);
  const mid = await updateEngines(rows(), ['4.5.2-stable'], fetcher(), '4.2');
  assert.deepEqual(mid.rows.map((x) => x.minor), ['4.2', '4.5', '4.7', '4.8']);
});

test('the oldest minor is added when it has no row, and an older tag does not replace the first row', async () => {
  const first = await updateEngines([], ['4.2.2-stable'], fetcher(), '4.2');
  assert.deepEqual(first.changed, ['4.2.2-stable'], 'a minor equal to `from` is not older than it');
  assert.deepEqual(first.problems, []);
  const urls = [];
  const older = await updateEngines(rows(), ['4.2.1-stable', '4.2-stable'], fetcher(urls), '4.2');
  assert.deepEqual(older.changed, []);
  assert.deepEqual(urls, [], 'the first row is compared like the others');
  assert.deepEqual(older.rows, rows());
});

test('a minor that already has a row is kept current even when it is older than `from`', async () => {
  const old = [{ minor: '4.1', tag: '4.1.4-stable', asset: 'Godot_v4.1.4-stable_linux.x86_64.zip', sha512: SHA(1) }];
  const r = await updateEngines(old, ['4.1.5-stable'], fetcher(), '4.2');
  assert.deepEqual(r.changed, ['4.1.5-stable']);
  assert.equal(r.rows[0].tag, '4.1.5-stable');
});

test('an engine file that is not there reads as empty, and an update makes it', async () => {
  const missing = join(tempDir('engines'), 'nope.json');
  assert.deepEqual(readEngines(missing), { about: '', from: '0.0', engines: [] });
  const { paths } = layout(['4.7-stable', '4.7.2-stable']);
  await update({ ...paths, enginesFile: missing, deps: fakeDeps() });
  assert.deepEqual(readEngines(missing).engines.map((e) => e.tag), ['4.7.3-stable', '4.8-stable']);
});

test('the default checksum fetch returns the text, and fails with the address and status when the answer is not ok', async () => {
  const saved = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => ({ ok: String(url).endsWith('/good'), status: 404, text: async () => 'the text' });
    assert.equal(await defaultDeps.fetchText('https://example.test/good'), 'the text');
    await assert.rejects(defaultDeps.fetchText('https://example.test/bad'), /^Error: https:\/\/example\.test\/bad: 404$/);
  } finally {
    globalThis.fetch = saved;
  }
});

test('checksum downloads retry only temporary failures and stop after three attempts', async (t) => {
  const url = 'https://example.test/SHA512-SUMS.txt';
  const saved = globalThis.fetch;
  t.after(() => { globalThis.fetch = saved; });
  const waits = [];
  const get = () => defaultDeps.fetchText(url, async (ms) => waits.push(ms));
  let attempts = 0;
  globalThis.fetch = async (_, { signal }) => {
    assert.ok(signal instanceof AbortSignal);
    if (++attempts === 1) throw new Error('timeout');
    return attempts === 2 ? new Response('', { status: 503 }) : new Response('sums');
  };
  assert.equal(await get(), 'sums');
  assert.deepEqual(waits, [1000, 2000]);
  attempts = 0;
  globalThis.fetch = async () => { attempts++; throw new Error('offline'); };
  await assert.rejects(get(), /SHA512-SUMS.txt: offline/);
  assert.equal(attempts, 3);
  attempts = 0;
  globalThis.fetch = async () => { attempts++; return new Response('', { status: 404 }); };
  await assert.rejects(get(), /404/);
  assert.equal(attempts, 1);
});

test('when the checksums cannot be read, the rows stay and the reason is kept', async () => {
  const broken = await updateEngines(rows(), ['4.7.3-stable'], async () => { throw new Error('offline'); }, '4.2');
  assert.deepEqual(broken.rows, rows());
  assert.deepEqual(broken.problems, ['4.7.3-stable: offline']);
  const missing = await updateEngines(rows(), ['4.7.3-stable'], async () => `${SHA(1)}  something_else.zip\n`, '4.2');
  assert.deepEqual(missing.rows, rows());
  assert.match(missing.problems[0], /4\.7\.3-stable: no Linux build in its SHA512-SUMS\.txt/);
});

test('the committed engine rows: one per minor, each the last tag of its minor, each with a real checksum', () => {
  const { engines, from } = readEngines(ENGINES_FILE);
  assert.equal(from, '4.2');
  assert.deepEqual(engines.map((e) => e.minor), [...new Set(engines.map((e) => e.minor))], 'one row per minor');
  for (const e of engines) {
    assert.match(e.sha512, /^[0-9a-f]{128}$/, `${e.tag}: a SHA-512`);
    assert.equal(e.asset, `Godot_v${e.tag}_linux.x86_64.zip`, `${e.tag}: the asset is named after the tag`);
    if (!e.prerelease) assert.equal(parseTag(e.tag)?.minor, e.minor, `${e.tag} belongs to ${e.minor}`);
  }
  const stable = engines.filter((e) => !e.prerelease);
  assert.deepEqual(stable.map((e) => e.tag), lastOfEachMinor(readStableTags()).filter((t) => compareTags(t, '4.2-stable') >= 0), 'each row is the last tag of its minor');
});

// ---- the update ---------------------------------------------------------------------------------

/**
 * Generators that write small, deterministic files from the tags they are given, so a test can tell
 * exactly which tags each one saw. `counts` follow the tag index: classes 100 + i, symbols 1000 + 10 i.
 */
function fakeDeps({ remote = LS_REMOTE, fail = null } = {}) {
  const calls = [];
  const put = (dir, name, text) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), text); };
  const maybeFail = (which) => { if (fail === which) throw new Error(`${which} failed`); };
  return {
    calls,
    listRemote: () => remote,
    fetchText: fetcher(),
    writeFacts({ tags, out }) {
      calls.push(['facts', tags]);
      maybeFail('facts');
      put(out, 'symbols.json.gz', `symbols ${tags.join(',')}`);
      put(out, 'manifest.json', JSON.stringify({ counts: tags.map((t, i) => ({ version: t.replace(/-stable$/, ''), classes: 100 + i, symbols: 1000 + 10 * i, deprecated: i })) }));
    },
    writeWarnings({ tags, out }) { calls.push(['warnings', tags]); maybeFail('warnings'); put(out, 'warnings.json', `warnings ${tags.join(',')}`); },
    writeCompat({ tags, out }) { calls.push(['compat', tags]); maybeFail('compat'); put(out, 'compat_classes.json', `compat ${tags.join(',')}`); },
    writeRenames({ tag, out }) { calls.push(['renames', tag]); maybeFail('renames'); put(out, 'renames_3to4.json', `renames ${tag}`); },
    loadFacts: (dir) => ({ dir }),
    buildSheet: (facts) => `sheet of ${readFileSync(join(facts.dir, 'symbols.json.gz'), 'utf8')}`,
  };
}

/** A repository layout in a temp folder: the tag list, the facts folder with one measured file, the sheet, the engine rows. */
function layout(tags) {
  const root = tempDir('layout');
  const paths = {
    tagsFile: join(root, 'stable-tags.json'),
    factsDir: join(root, 'facts'),
    sheetFile: join(root, 'references', 'version-cheatsheet.md'),
    enginesFile: join(root, 'engines.json'),
  };
  writeFileSync(paths.tagsFile, `${JSON.stringify({ about: 'x', tags }, null, 1)}\n`);
  mkdirSync(paths.factsDir, { recursive: true });
  writeFileSync(join(paths.factsDir, 'runtime.json'), '{"measured":"by the engine"}\n');
  writeFileSync(paths.enginesFile, `${JSON.stringify({ about: 'rows', from: '4.2', engines: [{ minor: '4.7', tag: '4.7.2-stable', asset: 'Godot_v4.7.2-stable_linux.x86_64.zip', sha512: SHA(2) }] }, null, 1)}\n`);
  return { root, paths };
}

const snapshot = (dir) => {
  const out = {};
  const walk = (d, rel = '') => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name), `${rel}${e.name}/`);
      else out[`${rel}${e.name}`] = readFileSync(join(d, e.name), 'utf8');
    }
  };
  walk(dir);
  return out;
};

test('new tags: the list grows, every generator sees the whole list, and the text says what changed', async () => {
  const { root, paths } = layout(['4.7-stable', '4.7.1-stable', '4.7.2-stable']);
  const deps = fakeDeps();
  const r = await update({ ...paths, deps });
  assert.deepEqual(r.fresh, ['4.7.3-stable', '4.8-stable']);
  assert.equal(r.changed, true);

  const all = ['4.7-stable', '4.7.1-stable', '4.7.2-stable', '4.7.3-stable', '4.8-stable'];
  assert.deepEqual(readStableTags(paths.tagsFile), all);
  assert.deepEqual(deps.calls, [
    ['facts', all],
    ['warnings', ['4.7.3-stable', '4.8-stable']],
    ['compat', ['4.7.3-stable', '4.8-stable']],
    ['renames', '4.8-stable'],
  ], 'facts get every tag, the per-minor tables the last tag of each minor, the renames the newest');
  assert.equal(readFileSync(join(paths.factsDir, 'symbols.json.gz'), 'utf8'), `symbols ${all.join(',')}`);
  assert.equal(readFileSync(join(paths.factsDir, 'renames_3to4.json'), 'utf8'), 'renames 4.8-stable');
  assert.equal(readFileSync(paths.sheetFile, 'utf8'), `sheet of symbols ${all.join(',')}`, 'the sheet is made from the rebuilt facts');
  assert.equal(readFileSync(join(paths.factsDir, 'runtime.json'), 'utf8'), '{"measured":"by the engine"}\n', 'a measured file is left as it was');

  assert.ok(r.files.includes(paths.enginesFile), 'engine rows that changed are in the list of rebuilt files');
  const engines = readEngines(paths.enginesFile);
  assert.deepEqual(engines.engines.map((e) => e.tag), ['4.7.3-stable', '4.8-stable']);
  assert.equal(engines.from, '4.2');
  assert.equal(engines.about, 'rows');

  assert.match(r.body, /new stable tags: 4\.7\.3-stable, 4\.8-stable/);
  assert.match(r.body, /\| 4\.7\.3 \| 103 \(\+1\) \| 1,030 \(\+10\) \| 3 \(\+1\) \|/, 'a row per new tag with the change from the tag before');
  assert.match(r.body, /\| 4\.8 \| 104 \(\+1\) \| 1,040 \(\+10\) \| 4 \(\+1\) \|/);
  assert.match(r.body, /Measure 4\.8\..*runtime\.json.*build-runtime\.mjs/, 'a new minor needs the engine, and the text says so');
  assert.doesNotMatch(r.body, /Measure 4\.7\./, 'a patch release of a minor already measured does not');
  assert.match(r.body, /Stable tags of another major version were left alone.*5\.0-stable/);
  assert.ok(existsSync(root));
});

test('a failing generator leaves every file as it was', async () => {
  for (const fail of ['facts', 'warnings', 'compat', 'renames']) {
    const { root, paths } = layout(['4.7-stable', '4.7.2-stable']);
    const before = snapshot(root);
    await assert.rejects(update({ ...paths, deps: fakeDeps({ fail }) }), new RegExp(`${fail} failed`));
    assert.deepEqual(snapshot(root), before, `after ${fail} failed`);
  }
});

test('a dry run says what it would do and writes nothing', async () => {
  const { root, paths } = layout(['4.7-stable', '4.7.2-stable']);
  const before = snapshot(root);
  const r = await update({ ...paths, dryRun: true, deps: fakeDeps() });
  assert.equal(r.changed, false);
  assert.deepEqual(r.fresh, ['4.7.3-stable', '4.8-stable']);
  assert.ok(r.files.some((f) => f.endsWith('stable-tags.json')) && r.files.some((f) => f.endsWith('manifest.json')), 'it lists the files it would write');
  assert.deepEqual(snapshot(root), before);
});

test('nothing new means nothing is built, and the list is not touched', async () => {
  const { root, paths } = layout(['4.7.2-stable', '4.7.3-stable', '4.8-stable']);
  const before = snapshot(root);
  const deps = fakeDeps();
  const r = await update({ ...paths, deps });
  assert.deepEqual(r.fresh, []);
  assert.equal(r.changed, false);
  assert.deepEqual(deps.calls, []);
  assert.deepEqual(snapshot(root), before);
});

test('engine rows that did not change are neither listed nor rewritten', async () => {
  const { root, paths } = layout(['4.1-stable', '4.1.1-stable']);
  const rowsBefore = readFileSync(paths.enginesFile, 'utf8');
  const r = await update({ ...paths, explicit: ['4.1.5-stable'], deps: fakeDeps() });
  assert.equal(r.changed, true);
  assert.deepEqual(r.enginesChanged, []);
  assert.ok(!r.files.includes(paths.enginesFile), 'it is not in the list of files rebuilt');
  assert.ok(r.files.includes(paths.sheetFile) && r.files.includes(paths.tagsFile));
  assert.equal(readFileSync(paths.enginesFile, 'utf8'), rowsBefore);
  assert.doesNotMatch(r.body, /engines\.json/);
  assert.ok(existsSync(root));
});

test('tags can be named instead of read from the remote, and a tag already known is not new', async () => {
  const { paths } = layout(['4.7-stable', '4.7.2-stable']);
  const deps = fakeDeps({ remote: '' });
  const r = await update({ ...paths, explicit: ['4.7.2-stable', '4.7.3-stable'], deps });
  assert.deepEqual(r.fresh, ['4.7.3-stable']);
  assert.deepEqual(readStableTags(paths.tagsFile), ['4.7-stable', '4.7.2-stable', '4.7.3-stable']);
  await assert.rejects(update({ ...paths, explicit: ['4.8-rc1'], deps }), /not a stable 4\.x tag: 4\.8-rc1/);
});

// ---- the simulation -----------------------------------------------------------------------------

/** Build the "committed" state by running the fakes over the whole list, as a maintainer's last run would have. */
async function committed(tags) {
  const state = layout(tags);
  writeStableTags(tags, state.paths.tagsFile);
  const deps = fakeDeps();
  const work = tempDir('state');
  deps.writeFacts({ tags, out: work });
  deps.writeWarnings({ tags: lastOfEachMinor(tags), out: work });
  deps.writeCompat({ tags: lastOfEachMinor(tags), out: work });
  deps.writeRenames({ tag: newestTag(tags), out: work });
  for (const name of GENERATED) writeFileSync(join(state.paths.factsDir, name), readFileSync(join(work, name)));
  mkdirSync(join(state.root, 'references'), { recursive: true });
  writeFileSync(state.paths.sheetFile, deps.buildSheet({ dir: work }));
  const rowsOf = lastOfEachMinor(tags).map((t) => ({ minor: parseTag(t).minor, tag: t, asset: `Godot_v${t}_linux.x86_64.zip`, sha512: SHA(5) }));
  writeFileSync(state.paths.enginesFile, `${JSON.stringify({ about: 'rows', from: '4.2', engines: rowsOf.filter((r) => compareTags(r.tag, '4.2-stable') >= 0) }, null, 1)}\n`);
  return state;
}

const LIST = ['4.1-stable', '4.1.4-stable', '4.2-stable', '4.2.2-stable', '4.3-stable', '4.4-stable', '4.4.1-stable', '4.5-stable', '4.5.1-stable', '4.5.2-stable'];

test('pretending a tag is new rebuilds the committed files byte for byte', async () => {
  for (const tag of ['4.5.2-stable', '4.5-stable', '4.2.2-stable', '4.1.4-stable', '4.3-stable']) {
    const state = await committed(LIST);
    const before = snapshot(state.root);
    const r = await simulate({ tag, ...state.paths, deps: fakeDeps() });
    assert.equal(r.equal, true, `${tag}: ${JSON.stringify(r.compared.filter((c) => !c.equal))}`);
    assert.equal(r.compared.length, 2 + GENERATED.length + 1, 'the tag list, the five generated facts, the sheet and the engine rows are compared');
    assert.match(r.body, new RegExp(`new stable tags: ${tag.replace(/\./g, '\\.')}`), 'the pull request text is made too');
    assert.deepEqual(snapshot(state.root), before, `${tag}: the committed files are untouched`);
  }
});

test('a failed checksum download explains the engine difference and still fails the rebuild', async () => {
  const { paths } = await committed(LIST);
  const output = [];
  const deps = { ...fakeDeps(), fetchText: async () => { throw new Error('offline'); } };
  const result = await simulate({ tag: '4.5.2-stable', ...paths, deps, log: line => output.push(line) });
  assert.equal(result.equal, false);
  assert.match(output.join('\n'), /engine row for 4\.5\.2-stable: offline/);
});

test('a different gzip encoding is accepted only with identical JSON and two accurate manifests', async () => {
  const { paths } = await committed(LIST);
  const deps = fakeDeps();
  const { writeFacts, buildSheet } = deps;
  const sheet = buildSheet({ dir: paths.factsDir });
  deps.buildSheet = () => sheet;
  function writeArchive(opts, level, { json = '{"value":1}', edit = () => {} } = {}) {
    writeFacts(opts);
    const file = join(opts.out, 'manifest.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    const gzip = gzipSync(json, { level });
    manifest.symbols = {
      file: 'symbols.json.gz', bytesJson: Buffer.byteLength(json), bytesGzip: gzip.length,
      sha256: createHash('sha256').update(gzip).digest('hex'),
    };
    edit(manifest, gzip);
    writeFileSync(join(opts.out, 'symbols.json.gz'), gzip);
    writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  const tag = '4.5.2-stable';
  const compare = async (before, after) => {
    writeArchive({ tags: LIST, out: paths.factsDir }, 0, before);
    deps.writeFacts = (opts) => writeArchive(opts, 9, after);
    return simulate({ tag, ...paths, deps });
  };
  const result = await compare();
  assert.equal(result.equal, true);
  assert.equal(result.compared.filter((c) => c.reencoded).length, 2);
  const lines = [];
  assert.equal(await main(['simulate', tag], { paths, deps, out: (s) => lines.push(s) }), 0);
  assert.match(lines.at(-1), /only the gzip encoding differs/);
  for (const change of [
    { json: '{"value":2}' },
    { edit: (m) => { m.counts[0].classes++; } },
    { edit: (m) => { m.symbols.sha256 = 'wrong'; } },
    { edit: (m) => { m.symbols.bytesGzip++; } },
    { edit: (m) => { m.symbols.bytesJson++; } },
    { edit: (_, gzip) => { gzip[0] = 0; } },
  ]) {
    assert.equal((await compare(change)).equal, false);
    assert.equal((await compare(undefined, change)).equal, false);
  }
});

test('a hand-edited committed file shows up as different, whichever one it is', async () => {
  const edits = {
    'facts/symbols.json.gz': (p) => join(p.factsDir, 'symbols.json.gz'),
    'facts/warnings.json': (p) => join(p.factsDir, 'warnings.json'),
    'facts/compat_classes.json': (p) => join(p.factsDir, 'compat_classes.json'),
    'facts/renames_3to4.json': (p) => join(p.factsDir, 'renames_3to4.json'),
    'facts/manifest.json': (p) => join(p.factsDir, 'manifest.json'),
    'sheet': (p) => p.sheetFile,
    'tag list': (p) => p.tagsFile,
    'engine rows': (p) => p.enginesFile,
  };
  for (const [name, locate] of Object.entries(edits)) {
    const state = await committed(LIST);
    const file = locate(state.paths);
    writeFileSync(file, `${readFileSync(file, 'utf8')} `);
    const r = await simulate({ tag: '4.5.2-stable', ...state.paths, deps: fakeDeps() });
    assert.equal(r.equal, false, name);
    assert.deepEqual(r.compared.filter((c) => !c.equal).map((c) => c.file), [file], `${name}: only that file differs`);
  }
});

test('a generator that changes its output between runs is caught the same way', async () => {
  const state = await committed(LIST);
  const deps = fakeDeps();
  const writeWarnings = deps.writeWarnings;
  deps.writeWarnings = (opts) => { writeWarnings(opts); writeFileSync(join(opts.out, 'warnings.json'), `${Date.now()}`); };
  const r = await simulate({ tag: '4.5.2-stable', ...state.paths, deps });
  assert.equal(r.equal, false);
});

test('a generator that forgets to write its file is an error, and the old file is not published as new', async () => {
  const forgetful = (name, file) => {
    const deps = fakeDeps();
    const real = deps[name];
    deps[name] = (opts) => {
      real(opts);
      rmSync(join(opts.out, file));
    };
    return deps;
  };
  for (const [name, file, generator] of [
    ['writeFacts', 'symbols.json.gz', 'build-facts'], ['writeFacts', 'manifest.json', 'build-facts'],
    ['writeWarnings', 'warnings.json', 'build-warnings'], ['writeCompat', 'compat_classes.json', 'build-compat'], ['writeRenames', 'renames_3to4.json', 'build-renames'],
  ]) {
    const state = await committed(LIST);
    const before = snapshot(state.root);
    const message = new RegExp(`tools/${generator}\\.mjs did not write ${file.replace(/\./g, '\\.')}`);
    await assert.rejects(simulate({ tag: '4.5.2-stable', ...state.paths, deps: forgetful(name, file) }), message, `${name} ${file} (simulation)`);
    assert.deepEqual(snapshot(state.root), before, `${file}: nothing was written (simulation)`);

    const live = layout(['4.7-stable', '4.7.2-stable']);
    for (const f of GENERATED) writeFileSync(join(live.paths.factsDir, f), `old ${f}`);
    const liveBefore = snapshot(live.root);
    await assert.rejects(update({ ...live.paths, deps: forgetful(name, file) }), message, `${name} ${file} (update)`);
    assert.deepEqual(snapshot(live.root), liveBefore, `${file}: the old file was not published as rebuilt`);
  }
});

test('only a tag that is in the list can be pretended about', async () => {
  const state = await committed(LIST);
  await assert.rejects(simulate({ tag: '4.9-stable', ...state.paths, deps: fakeDeps() }), /4\.9-stable is not in/);
});

test('the simulation and the update leave no folder behind, unless asked to keep it', async () => {
  const state = await committed(LIST);
  const mine = tempDir('tmpdir'); // a private temp folder, so another test process cannot add to the listing
  const names = ['TMPDIR', 'TMP', 'TEMP'];
  const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
  for (const n of names) process.env[n] = mine;
  try {
    await simulate({ tag: '4.5.2-stable', ...state.paths, deps: fakeDeps() });
    assert.deepEqual(readdirSync(mine), [], 'nothing is left of the copy or of the update\'s staging folder');
    const kept = await simulate({ tag: '4.5.2-stable', ...state.paths, deps: fakeDeps(), keep: true });
    assert.deepEqual(readdirSync(mine).map((n) => join(mine, n)), [kept.kept], 'only the copy that was asked for stays');
    assert.ok(existsSync(join(kept.kept, 'facts', 'warnings.json')), 'and it holds what was rebuilt');
  } finally {
    for (const n of names) { if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n]; }
  }
});

// ---- the text and the command line -------------------------------------------------------------

test('the pull request text reads the real manifest', () => {
  const manifest = JSON.parse(readFileSync(join(FACTS, 'manifest.json'), 'utf8'));
  const list = readStableTags();
  const body = prBody({ fresh: ['4.7.2-stable'], knownBefore: list.filter((t) => t !== '4.7.2-stable'), manifest });
  const c = manifest.counts.at(-2);
  const p = manifest.counts.at(-3);
  assert.equal(c.version, '4.7.2');
  const sign = (n) => (n >= 0 ? '+' : '−');
  assert.ok(body.includes(`| 4.7.2 | ${c.classes.toLocaleString('en-US')} (${sign(c.classes - p.classes)}${Math.abs(c.classes - p.classes)}) |`), body);
  assert.doesNotMatch(body, /Measure/, 'a patch of a known minor needs no measuring');
  const minor = prBody({ fresh: ['4.7-stable'], knownBefore: list.filter((t) => !t.startsWith('4.7')), manifest });
  assert.match(minor, /Measure 4\.7\./);
  assert.match(minor, /SYNTAX_SINCE/);
});

test('the pull request text names only what happened', () => {
  const manifest = { counts: [{ version: '4.7', classes: 10, symbols: 100, deprecated: 5 }, { version: '4.7.1', classes: 11, symbols: 99, deprecated: 5 }] };
  const known = ['4.7-stable'];
  const plain = prBody({ fresh: ['4.7.1-stable'], knownBefore: known, manifest });
  assert.match(plain, /\| 4\.7\.1 \| 11 \(\+1\) \| 99 \(−1\) \| 5 \(\+0\) \|/, 'a fall is shown with a minus sign');
  assert.doesNotMatch(plain, /engines\.json|Not done|another major version/, 'nothing about engines, problems or other majors when there were none');
  const full = prBody({ fresh: ['4.7.1-stable'], knownBefore: known, manifest, enginesChanged: ['4.7.1-stable'], problems: ['4.7.1-stable: offline'], ignored: ['5.0-stable'] });
  assert.match(full, /- `tools\/data\/engines\.json`: 4\.7\.1-stable/);
  assert.match(full, /Not done:\n- 4\.7\.1-stable: offline/);
  assert.match(full, /another major version were left alone[^\n]*5\.0-stable/);
  const none = prBody({ fresh: ['4.9-stable'], knownBefore: known, manifest });
  assert.doesNotMatch(none, /\| Version \|/, 'no table when the manifest has no row for the tag');
  assert.match(none, /Measure 4\.9\./);
});

test('the command line: check exits 10 with new tags and 0 without, and says which', async () => {
  const { paths } = layout(['4.7.2-stable', '4.7.3-stable']);
  const remote = join(tempDir('remote'), 'ls-remote.txt');
  writeFileSync(remote, LS_REMOTE);
  const lines = [];
  assert.equal(await main(['check', '--remote-file', remote], { out: (s) => lines.push(s), paths }), 10);
  assert.deepEqual(lines, ['the facts cover 2 stable tags, newest 4.7.3-stable', 'left alone (another major version): 5.0-stable', 'new stable tags: 4.8-stable']);
  writeFileSync(remote, '');
  lines.length = 0;
  assert.equal(await main(['check', '--remote-file', remote], { out: (s) => lines.push(s), paths }), 0);
  assert.equal(lines.at(-1), 'nothing new on the engine\'s repository');
});

test('the command line: update writes the body file and the Actions outputs', async () => {
  const { root, paths } = layout(['4.7-stable', '4.7.2-stable']);
  const remote = join(root, 'ls-remote.txt');
  writeFileSync(remote, LS_REMOTE);
  const body = join(root, 'body.md');
  const output = join(root, 'github-output.txt');
  writeFileSync(output, '');
  const saved = process.env.GITHUB_OUTPUT;
  process.env.GITHUB_OUTPUT = output;
  const lines = [];
  try {
    assert.equal(await main(['update', '--body', body, '--remote-file', remote], { out: (s) => lines.push(s), paths, deps: fakeDeps() }), 0);
  } finally {
    if (saved === undefined) delete process.env.GITHUB_OUTPUT; else process.env.GITHUB_OUTPUT = saved;
  }
  assert.match(readFileSync(body, 'utf8'), /new stable tags: 4\.7\.3-stable, 4\.8-stable/);
  const out = Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  assert.deepEqual(out, {
    changed: 'true',
    title: 'Godot 4.7.3, 4.8: rebuild the facts',
    branch: 'godot-watch/4.7.3-4.8',
    tags: '4.7.3-stable,4.8-stable',
  });
  assert.ok(lines.some((l) => l.includes('stable-tags.json')), 'the files it rebuilt are listed');
});

test('the command line: check with nothing new prints two lines and exits 0', async () => {
  const { paths } = layout(['4.7.2-stable', '4.7.3-stable', '4.8-stable']);
  const remote = join(tempDir('remote'), 'ls-remote.txt');
  writeFileSync(remote, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\trefs/tags/4.7.2-stable\n');
  const lines = [];
  assert.equal(await main(['check', '--remote-file', remote], { out: (s) => lines.push(s), paths }), 0);
  assert.deepEqual(lines, ['the facts cover 3 stable tags, newest 4.8-stable', 'nothing new on the engine\'s repository']);
});

test('the command line: update with nothing new says so, exits 0 and writes no body', async () => {
  const { root, paths } = layout(['4.7.2-stable', '4.7.3-stable', '4.8-stable']);
  const remote = join(root, 'ls-remote.txt');
  writeFileSync(remote, LS_REMOTE);
  const body = join(root, 'body.md');
  const lines = [];
  assert.equal(await main(['update', '--body', body, '--remote-file', remote], { out: (s) => lines.push(s), paths, deps: fakeDeps() }), 0);
  assert.deepEqual(lines, ['nothing to do: the facts already cover every stable tag']);
  assert.equal(existsSync(body), false);
});

test('the command line: a dry run lists what it would rebuild and needs no body file', async () => {
  const { root, paths } = layout(['4.7-stable', '4.7.2-stable']);
  const remote = join(root, 'ls-remote.txt');
  writeFileSync(remote, LS_REMOTE);
  const before = snapshot(root);
  const lines = [];
  assert.equal(await main(['update', '--dry-run', '--remote-file', remote], { out: (s) => lines.push(s), paths, deps: fakeDeps() }), 0);
  assert.equal(lines[0], 'rebuilding for 4 tags (2 new: 4.7.3-stable, 4.8-stable)', 'the log comes first');
  assert.ok(lines.includes('would rebuild:'));
  assert.ok(lines.some((l) => l.includes('stable-tags.json')));
  assert.equal(lines.at(-1), '4.7.3-stable, 4.8-stable: done');
  assert.deepEqual(snapshot(root), before, 'nothing was written');
});

test('the command line: an option that needs a value, a flag before the tag, and an unknown command with a tag', async () => {
  const { paths } = layout(['4.7.2-stable']);
  await assert.rejects(main(['update', '--tags'], { out: () => {}, paths, deps: fakeDeps() }), /--tags needs a value/);
  const state = await committed(LIST);
  const lines = [];
  assert.equal(await main(['simulate', '--keep', '4.5.2-stable', '--show-body'], { out: (s) => lines.push(s), paths: state.paths, deps: fakeDeps() }), 0);
  const kept = lines.find((l) => l.startsWith('kept: '));
  assert.ok(kept, 'a flag before the tag is a flag, and --keep says where the copy is');
  scratch.push(kept.slice('kept: '.length));
  assert.ok(lines.some((l) => l.includes('The engine\'s repository has new stable tags: 4.5.2-stable')), '--show-body prints the text');
  const quiet = [];
  assert.equal(await main(['simulate', '4.5.2-stable'], { out: (s) => quiet.push(s), paths: state.paths, deps: fakeDeps() }), 0);
  assert.ok(!quiet.some((l) => l.startsWith('kept: ')) && !quiet.some((l) => l.includes('has new stable tags')), 'without the flags neither is printed');
  assert.equal(await main(['bogus', '4.5.2-stable'], { out: () => {}, paths: state.paths, deps: fakeDeps() }), 2);
});

test('the command line: simulate exits 0 when equal and 1 when a file differs; no tag is a usage error', async () => {
  const state = await committed(LIST);
  const lines = [];
  assert.equal(await main(['simulate', '4.5.2-stable'], { out: (s) => lines.push(s), paths: state.paths, deps: fakeDeps() }), 0);
  assert.match(lines.at(-1), /4\.5\.2-stable: every rebuilt file is byte for byte the committed one/);
  assert.ok(lines.some((l) => /^ {2}equal {4}.*stable-tags\.json/.test(l)));
  writeFileSync(state.paths.sheetFile, 'edited by hand\n');
  lines.length = 0;
  assert.equal(await main(['simulate', '4.5.2-stable'], { out: (s) => lines.push(s), paths: state.paths, deps: fakeDeps() }), 1);
  assert.ok(lines.some((l) => /DIFFERENT {2}.*version-cheatsheet\.md/.test(l)));
  assert.equal(await main(['simulate'], { out: () => {}, paths: state.paths }), 2);
  assert.equal(await main(['bogus'], { out: () => {}, paths: state.paths }), 2);
});
