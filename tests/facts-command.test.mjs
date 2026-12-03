import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { lib, runCli } from './helpers.mjs';
import { generatorHash } from '../tools/build-facts.mjs';

const { invocation } = await lib('cli/context.mjs');

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const MANIFEST = JSON.parse(readFileSync(join(ROOT, 'skills', 'unslop-godot', 'facts', 'manifest.json'), 'utf8'));

test('facts lists every version the facts cover, with the size of each class reference', async () => {
  const r = await runCli(['facts', '--godot', '4.2']);
  assert.equal(r.code, 0);
  const rows = r.out.split('\n').filter((l) => /^\s+4\.\d/.test(l));
  assert.equal(rows.length, MANIFEST.versions.length);
  const last = MANIFEST.counts[MANIFEST.counts.length - 1];
  assert.match(rows[rows.length - 1], new RegExp(`${last.version.replace('.', '\\.')}\\s+${last.classes} classes\\s+${last.symbols} symbols`));
  assert.match(r.out, new RegExp(`${MANIFEST.versions.length} versions`));
  assert.match(r.out, /read from the engine source \(https:\/\/github\.com\/godotengine\/godot\)\./);
  assert.doesNotMatch(r.out, /\b[0-9a-f]{9,}\b/, 'no hash of the generator or of a commit: that is maintainer data, and --json has it');
  assert.ok(r.out.includes(`${invocation()} facts --json has the commit each one came from.`));
});

test('facts marks the version that answers for the target, a minor version meaning its last patch release', async () => {
  const r = await runCli(['facts', '--godot', '4.2']);
  const marked = r.out.split('\n').filter((l) => l.includes('<-'));
  assert.equal(marked.length, 1);
  assert.match(marked[0], /^\s+4\.2\.2\s/);
  assert.match(r.out, /Answering for Godot 4\.2 \(from --godot\)\./);
  const exact = await runCli(['facts', '--godot', '4.4.1']);
  assert.match(exact.out.split('\n').find((l) => l.includes('<-')), /^\s+4\.4\.1\s/);
});

test('facts says when the target is newer than the facts, and when there is no target', async () => {
  const newer = await runCli(['facts', '--godot', '4.9']);
  assert.match(newer.out, /Godot 4\.9 is not covered, so answers use 4\.7\.2\./);
  const none = await runCli(['facts']);
  assert.match(none.out, /No project here and no --godot: unslop-godot answers for the newest version\./);
});

test('facts --json carries the same rows and the commit each came from', async () => {
  const r = await runCli(['facts', '--json', '--godot', '4.6']);
  const doc = JSON.parse(r.out);
  assert.equal(doc.tool, 'unslop-godot');
  assert.equal(doc.facts.count, MANIFEST.versions.length);
  assert.equal(doc.facts.answering_with, '4.6.3');
  assert.equal(doc.facts.versions[0].id, '4.0');
  assert.match(doc.facts.versions[0].commit, /^[0-9a-f]{40}$/);
  assert.equal(doc.facts.versions.every((v) => v.classes > 800 && v.symbols > 18000), true);
});

test('the manifest names the generator that built it, so a tools change without a rebuild fails here', () => {
  assert.equal(MANIFEST.generatorHash, generatorHash(), 'tools/build-facts.mjs or tools/lib changed after the facts were built: run node tools/build-facts.mjs --quiet (CONTRIBUTING.md)');
});

test('facts --update explains that this copy downloads nothing, and facts takes no names', async () => {
  const update = await runCli(['facts', '--update']);
  assert.equal(update.code, 2);
  assert.match(update.err, /does not download anything/);
  const named = await runCli(['facts', 'Node2D']);
  assert.equal(named.code, 2);
  assert.ok(named.err.startsWith(`Usage: ${invocation()} facts`), 'the usage names the command as it is typed here');
});
