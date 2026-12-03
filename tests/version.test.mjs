// The version resolver: what the project says, which binaries there are, and how they match.

import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { lib, runCli } from './helpers.mjs';

const { openProject } = await lib('project/project.mjs');
const { binaryName, chooseBinary, describeBinary, describeProject, resolveVersions } = await lib('version.mjs');

const posix = process.platform !== 'win32';
const dirs = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-version-'));
  dirs.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

const godotFile = (features, version = 5) => `config_version=${version}\n\n[application]\nconfig/name="Demo"\n${features === null ? '' : `config/features=PackedStringArray(${features})\n`}`;
const binary = (version, channel = 'stable', extra = '') => ({ path: `/engines/${version}-${channel}`, full: `${version}.${channel}${extra}.official.abc123`, version, channel });

test('the binary with the same minor version wins, stable before pre-release', () => {
  const list = [binary('4.7.2'), binary('4.4.1'), binary('4.4.4'), binary('4.4.5', 'rc1')];
  const picked = chooseBinary(list, '4.4');
  assert.equal(picked.relation, 'same');
  assert.equal(picked.binary.version, '4.4.4');
});

test('without the same minor, the nearest newer one is used, else the newest older one', () => {
  assert.deepEqual(chooseBinary([binary('4.7.2'), binary('4.5.1'), binary('4.2.2')], '4.3').binary.version, '4.5.1');
  assert.equal(chooseBinary([binary('4.7.2'), binary('4.5.1'), binary('4.2.2')], '4.3').relation, 'newer');
  const older = chooseBinary([binary('4.2.2'), binary('4.0.4')], '4.6');
  assert.equal(older.relation, 'older');
  assert.equal(older.binary.version, '4.2.2');
  assert.equal(chooseBinary([], '4.3').relation, 'none');
});

test('a Godot 3 binary is never picked', () => {
  assert.equal(chooseBinary([binary('3.5.3')], '4.3').relation, 'none');
});

test('the project says which version it is for, and how it knows', () => {
  const root = project({ 'project.godot': godotFile('"4.2", "Forward Plus"'), 'a.gd': 'extends Node\n' });
  const info = describeProject(openProject(root));
  assert.equal(info.declared, '4.2');
  assert.equal(info.target, '4.2');
  assert.equal(info.targetSource, 'project.godot');
  assert.equal(info.renderer, 'Forward Plus');
  assert.equal(info.godot3, false);
  assert.deepEqual(info.notes, []);
});

test('files only a newer editor writes are noticed', () => {
  const root = project({ 'project.godot': godotFile('"4.3"'), 'a.gd': 'extends Node\n', 'a.gd.uid': 'uid://abc\n' });
  const info = describeProject(openProject(root));
  assert.equal(info.newerEditorSeen, true);
  assert.match(info.notes[0], /says 4\.3, but .*\.uid.* 4\.4 or newer/);
});

test('a project with no version in project.godot is checked against the newest facts and says so', () => {
  const root = project({ 'project.godot': godotFile(null), 'a.gd': 'extends Node\n', 'a.gd.uid': 'uid://abc\n' });
  const info = describeProject(openProject(root));
  assert.equal(info.declared, null);
  assert.equal(info.inferredLowerBound, '4.4');
  assert.match(info.notes[0], /names no Godot version.*4\.4 or newer/);
});

test('a Godot 3 project is called one, and no binary is used for it', () => {
  const root = project({ 'project.godot': godotFile(null, 4), 'a.gd': 'extends Node\n' });
  const found = resolveVersions({ project: openProject(root), binaries: [binary('4.4.1')] });
  assert.equal(found.project.godot3, true);
  assert.equal(found.chosen, null);
  assert.equal(found.engineCheck, 'unavailable');
  assert.match(found.project.notes[0], /Godot 3 project/);
});

test('the mismatch sentence follows the matrix', () => {
  const root = project({ 'project.godot': godotFile('"4.3"'), 'a.gd': 'extends Node\n' });
  const p = openProject(root);
  assert.match(resolveVersions({ project: p, binaries: [binary('4.3.1')] }).mismatch, /matches the project/);
  const newer = resolveVersions({ project: p, binaries: [binary('4.7.2')] });
  assert.match(newer.mismatch, /newer than the project \(4\.3\).*4\.3 facts/);
  assert.equal(newer.engineCheck, 'available');
  const older = resolveVersions({ project: p, binaries: [binary('4.2.2')] });
  assert.match(older.mismatch, /older than the project/);
  assert.equal(older.engineCheck, 'advisory');
  const none = resolveVersions({ project: p, binaries: [] });
  assert.match(none.mismatch, /No Godot binary was found/);
  assert.equal(none.engineCheck, 'unavailable');
});

test('a binary path that is not a file is named as one, in text and in --json', { skip: !posix }, async () => {
  const root = project({ 'project.godot': godotFile('"4.2"'), 'a.gd': 'extends Node\n' });
  const missing = join(root, 'no-such-godot');
  const r = await runCli(['version', root, '--binary', missing]);
  assert.ok(r.out.includes(`The path you named, ${missing}, is not a file.`), r.out);
  const doc = JSON.parse((await runCli(['version', root, '--binary', missing, '--json'])).out);
  assert.deepEqual(doc.skipped, [{ path: missing, why: 'there is no file there' }]);
});

test('a pre-release binary is labelled as one', () => {
  const root = project({ 'project.godot': godotFile('"4.8"'), 'a.gd': 'extends Node\n' });
  const found = resolveVersions({ project: openProject(root), binaries: [binary('4.8', 'rc1')] });
  assert.equal(found.chosen.preRelease, true);
  assert.match(found.mismatch, /pre-release/);
});

test('a pre-release binary has one name in the sentence, in version and in doctor', { skip: !posix }, async () => {
  assert.equal(binaryName(describeBinary(binary('4.8', 'rc1'))), '4.8-rc1 (pre-release)');
  assert.equal(binaryName(describeBinary(binary('4.2.2'))), '4.2.2');
  assert.equal(binaryName(describeBinary(binary('4.2.2', 'stable', '.mono'))), '4.2.2 mono');
  const root = project({ 'project.godot': godotFile('"4.8"'), 'a.gd': 'extends Node\n' });
  const bin = join(root, '..', `fake-godot-${Date.now()}-rc`);
  writeFileSync(bin, '#!/bin/sh\necho "4.8.rc1.official.abcdef123"\n');
  chmodSync(bin, 0o755);
  dirs.push(bin);
  const shown = (await runCli(['version', root, '--binary', bin])).out;
  const checked = (await runCli(['doctor', root, '--binary', bin])).out;
  assert.match(shown, /^binary   4\.8-rc1 \(pre-release\)/m);
  assert.match(shown, /The Godot binary \(4\.8-rc1, a pre-release\) matches/);
  assert.match(checked, /1 binary: 4\.8-rc1 \(pre-release\)\./);
});

test('the command prints the target, the binary and the match', { skip: !posix }, async () => {
  const root = project({ 'project.godot': godotFile('"4.3"'), 'a.gd': 'extends Node\n' });
  const bin = join(root, '..', `fake-godot-${Date.now()}`);
  writeFileSync(bin, '#!/bin/sh\necho "4.3.stable.official.abcdef123"\n');
  chmodSync(bin, 0o755);
  dirs.push(bin);
  const res = await runCli(['version', root, '--binary', bin]);
  assert.equal(res.code, 0);
  assert.match(res.out, /target   Godot 4\.3  \(from project\.godot, config\/features "4\.3", config_version 5\)/);
  assert.match(res.out, /binary   4\.3  <- used for engine checks/);
  assert.match(res.out, /matches the project/);
  const json = JSON.parse((await runCli(['version', root, '--binary', bin, '--json'])).out);
  assert.equal(json.relation, 'same');
  assert.equal(json.project.target, '4.3');
});

test('with no project the command says to ask which version the code is for', async () => {
  const empty = project({ 'notes.txt': 'nothing here\n' });
  const res = await runCli(['version', empty, '--binary', '/nonexistent/godot']);
  assert.equal(res.code, 0);
  assert.match(res.out, /project  none/);
  assert.match(res.out, /ask which Godot version/);
});
