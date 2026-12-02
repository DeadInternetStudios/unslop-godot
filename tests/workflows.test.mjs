// The workflow files cannot be run here, so what can be checked about them is checked: every action
// is pinned to a commit, nothing from an event can reach a shell, permissions are written down, the
// engine rows CI reads have the fields the jobs use, and the commands the jobs run are there.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT } from './helpers.mjs';

const DIR = join(ROOT, '.github', 'workflows');
const files = readdirSync(DIR).filter((f) => f.endsWith('.yml')).sort();
const read = (f) => readFileSync(join(DIR, f), 'utf8');

test('the workflow files are the ones this project documents', () => {
  assert.deepEqual(files, ['action-check.yml', 'ci.yml', 'facts.yml', 'godot-watch.yml']);
});

/** The text of each `run:` step: the line after `run:` and, for a block, everything indented under it. */
function runBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length;
    const body = [];
    if (m[2] && !/^[|>][+-]?$/.test(m[2])) body.push(m[2]);
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() && lines[j].length - lines[j].trimStart().length <= indent) break;
      body.push(lines[j]);
    }
    blocks.push({ line: i + 1, body: body.join('\n') });
  }
  return blocks;
}

test('every action that is not this repository is pinned to a commit, with its release in a comment', () => {
  const pins = new Map();
  for (const f of files) {
    for (const [, action, ref, comment] of read(f).matchAll(/^\s*(?:- )?uses: (?!\.\/)([\w./-]+)@(\S+)(?: # (.*))?$/gm)) {
      assert.match(ref, /^[0-9a-f]{40}$/, `${f}: ${action}@${ref} is not a commit`);
      assert.match(comment ?? '', /^v\d+\.\d+\.\d+$/, `${f}: ${action} has no release comment`);
      const key = action;
      if (!pins.has(key)) pins.set(key, new Set());
      pins.get(key).add(`${ref} ${comment}`);
    }
  }
  assert.ok(pins.size >= 3, 'checkout, setup-node and cache are used');
  for (const [action, versions] of pins) assert.equal(versions.size, 1, `${action} is pinned to one version everywhere: ${[...versions].join(' | ')}`);
});

test('nothing from an event, an input or the matrix is pasted into a shell command', () => {
  for (const f of files) {
    for (const { line, body } of runBlocks(read(f))) {
      assert.doesNotMatch(body, /\$\{\{/, `${f}:${line}: an expression inside run: (pass it through env: instead)`);
    }
  }
});

test('permissions are written at the top of every workflow, and only the watcher may write', () => {
  for (const f of files) {
    const text = read(f);
    const top = /^permissions:\n((?: {2}[\w-]+: \w+\n)+)/m.exec(text);
    assert.ok(top, `${f} has a top-level permissions block`);
    const granted = Object.fromEntries([...top[1].matchAll(/ {2}([\w-]+): (\w+)/g)].map((m) => [m[1], m[2]]));
    if (f === 'godot-watch.yml') assert.deepEqual(granted, { contents: 'write', 'pull-requests': 'write', actions: 'write' });
    else assert.deepEqual(granted, { contents: 'read' }, f);
    assert.doesNotMatch(text, /^ {2,}permissions:/m, `${f}: a job does not widen what the file allows`);
  }
});

test('a job that does not push does not keep the token in the checkout', () => {
  for (const f of files.filter((n) => n !== 'godot-watch.yml')) {
    const steps = [...read(f).matchAll(/uses: actions\/checkout@\S+[^\n]*\n((?: {8,}[^\n]*\n)*)/g)];
    assert.ok(steps.length > 0, f);
    for (const [, withBlock] of steps) assert.match(withBlock, /persist-credentials: false/, f);
  }
});

test('every workflow cancels or queues its own earlier runs', () => {
  for (const f of files) assert.match(read(f), /^concurrency:\n {2}group: /m, f);
});

test('the commands the jobs run exist', () => {
  for (const f of files) {
    for (const { body } of runBlocks(read(f))) {
      for (const [, path] of body.matchAll(/\bnode (?:--test )?((?:tools|tests|action|skills)\/[\w./-]+)/g)) {
        assert.ok(existsSync(join(ROOT, path)), `${f}: ${path} is not in the repository`);
      }
    }
    for (const [, path] of read(f).matchAll(/^\s+path: ((?:examples|tests)\/[\w./-]+)$/gm)) assert.ok(existsSync(join(ROOT, path)), `${f}: ${path}`);
  }
});

test('the engine job runs the agree tool for every rule that has an engine matcher, and no other', () => {
  const tool = readFileSync(join(ROOT, 'tools', 'engine-agree.mjs'), 'utf8');
  const matchers = /const MATCHERS = \{([\s\S]*?)\n\};/.exec(tool)[1];
  const rules = [...matchers.matchAll(/^ {2}([A-Z]\d{3}):/gm)].map((m) => m[1]).sort();
  const loop = /for rule in ([A-Z0-9 ]+); do/.exec(read('ci.yml'));
  assert.ok(loop, 'ci.yml loops over rules');
  assert.deepEqual(loop[1].trim().split(/\s+/).sort(), rules, 'add a rule to MATCHERS and the job runs it');
});

test('the fields the engine job reads from the matrix are in every engine row', () => {
  const ci = read('ci.yml');
  const used = new Set([...ci.matchAll(/matrix\.([a-z0-9]+)/g)].map((m) => m[1]));
  for (const needed of ['tag', 'asset', 'sha512', 'minor', 'prerelease']) assert.ok(used.has(needed), `the job reads matrix.${needed}`);
  const { engines } = JSON.parse(readFileSync(join(ROOT, 'tools', 'data', 'engines.json'), 'utf8'));
  for (const field of ['tag', 'asset', 'sha512', 'minor']) {
    for (const row of engines) assert.ok(row[field], `${row.tag} has ${field}`);
  }
  for (const field of used) {
    if (['os', 'node', 'experimental'].includes(field)) continue; // the test job's own matrix
    assert.ok(['tag', 'asset', 'sha512', 'minor', 'prerelease'].includes(field), `matrix.${field} is not a field of an engine row`);
  }
  assert.match(ci, /echo "matrix=\$\(jq -c '\{include: \.engines\}' tools\/data\/engines\.json\)" >> "\$GITHUB_OUTPUT"/, 'the matrix is the file\'s rows');
});

test('the engine job checks the download against the checksum kept in the repository', () => {
  const ci = read('ci.yml');
  assert.match(ci, /sha512sum -c -/);
  assert.match(ci, /echo "\$\{SHA512\}  godot\.zip" \| sha512sum -c -/);
  assert.match(ci, /SHA512: \$\{\{ matrix\.sha512 \}\}/);
  assert.match(ci, /key: godot-\$\{\{ matrix\.sha512 \}\}/, 'a cached download is keyed by the checksum, so a changed file is not served from the cache');
});

test('the engine job checks the tag in the url against the rows, and the asset by its file name', () => {
  const ci = read('ci.yml');
  assert.match(ci, /releases\/download\/\$\{TAG\}\/\$\{ASSET\}/);
});

test('the watcher opens its pull request from a branch, never pushes to the default branch, and says how the tests went', () => {
  const w = read('godot-watch.yml');
  assert.match(w, /git checkout -b "\$BRANCH"/);
  assert.match(w, /git push --force origin "HEAD:refs\/heads\/\$BRANCH"/);
  assert.doesNotMatch(w, /git push [^\n]*\$BASE/, 'it never pushes to the base branch');
  assert.match(w, /gh pr create --head "\$BRANCH" --base "\$BASE"/);
  assert.match(w, /continue-on-error: true\n\s+run: npm test/, 'failing tests do not stop the pull request from being opened');
  assert.match(w, /TEST_RESULT: \$\{\{ steps\.test\.outcome \}\}/);
  assert.match(w, /gh workflow run ci\.yml --ref "\$BRANCH"/, 'a pull request made with the workflow token does not start ci by itself');
  assert.match(read('ci.yml'), /^ {2}workflow_dispatch:/m, 'so ci can be started that way');
  assert.match(w, /cron: '/);
});

test('the facts workflow simulates a tag that is in the list', () => {
  const f = read('facts.yml');
  const tag = /default: (4\.\d+(?:\.\d+)?-stable)/.exec(f)[1];
  const tags = JSON.parse(readFileSync(join(ROOT, 'tools', 'data', 'stable-tags.json'), 'utf8')).tags;
  assert.ok(tags.includes(tag), `${tag} is in stable-tags.json`);
  assert.match(f, /TAG: \$\{\{ inputs\.tag \|\| '4\.5\.2-stable' \}\}/);
  assert.ok(tags.includes('4.5.2-stable'));
});

test('the action workflow has one job that must fail on the demo and one that must pass on the clean project', () => {
  const a = read('action-check.yml');
  assert.match(a, /path: examples\/slop-arena\n/);
  assert.match(a, /path: tests\/fixtures\/clean-project\n/);
  assert.match(a, /continue-on-error: true/, 'the demo step is allowed to fail so the next step can check that it did');
  assert.match(a, /test "\$OUTCOME" = failure/);
  assert.match(a, /test "\$CODE" = 1/);
  assert.match(a, /test "\$FINDINGS" = 0/);
  assert.equal([...a.matchAll(/uses: \.\/$/gm)].length, 2, 'both jobs use the action from this checkout');
});

test('dependabot keeps the pins current', () => {
  const d = readFileSync(join(ROOT, '.github', 'dependabot.yml'), 'utf8');
  assert.match(d, /package-ecosystem: github-actions/);
  assert.match(d, /directory: \//);
});
