// The skill package: one zip file that holds the skill folder and nothing else, the same bytes every
// time, and a skill that runs when it is unpacked into an empty folder.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { crc32, inflateRawSync } from 'node:zlib';
import { buildSkill, cli, skillEntries, zip } from '../tools/build-skill.mjs';
import { appArchive, sourceArchive } from '../tools/build-raincut.mjs';
import { git } from '../tools/lib/engine-source.mjs';
import { projectGodot } from './harness.mjs';
import { ROOT, SKILL } from './helpers.mjs';

/** A zip reader that shares nothing with the writer: it reads the central directory, as an unzip tool does. */
function unzip(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'the end-of-directory record is there');
  const count = bytes.readUInt16LE(end + 10);
  const dirSize = bytes.readUInt32LE(end + 12);
  let at = bytes.readUInt32LE(end + 16);
  assert.equal(at + dirSize, end, 'the directory ends where the end record starts');
  const files = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50, 'a directory entry');
    const flags = bytes.readUInt16LE(at + 8);
    const method = bytes.readUInt16LE(at + 10);
    const date = bytes.readUInt16LE(at + 14);
    const checksum = bytes.readUInt32LE(at + 16);
    const packed = bytes.readUInt32LE(at + 20);
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extraLength = bytes.readUInt16LE(at + 30);
    const commentLength = bytes.readUInt16LE(at + 32);
    const mode = bytes.readUInt32LE(at + 38) >>> 16;
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString('utf8', at + 46, at + 46 + nameLength);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50, `${name}: a local header`);
    assert.equal(bytes.toString('utf8', local + 30, local + 30 + nameLength), name, `${name}: both headers agree on the name`);
    assert.equal(bytes.readUInt32LE(local + 14), checksum, `${name}: both headers agree on the checksum`);
    const dataAt = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const body = bytes.subarray(dataAt, dataAt + packed);
    assert.ok(method === 0 || method === 8, `${name}: stored or deflated`);
    const data = method === 8 ? inflateRawSync(body) : body;
    assert.equal(data.length, size, `${name}: the size`);
    assert.equal(crc32(data) >>> 0, checksum, `${name}: the checksum`);
    assert.equal(flags & 0x0800, 0x0800, `${name}: UTF-8 flag`);
    assert.equal(date, 0x0021, `${name}: 1980-01-01`);
    assert.ok(!files.has(name), `${name} appears once`);
    files.set(name, { data, mode, method });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : []));
const scratch = () => {
  const root = mkdtempSync(join(tmpdir(), 'unslop-pack-'));
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
};

test('the package holds every file of the skill folder, byte for byte, and the licence, and nothing else', () => {
  const files = unzip(zip(skillEntries()));
  const onDisk = walk(SKILL).map((p) => relative(SKILL, p).split(sep).join('/'));
  assert.ok(onDisk.length > 100, 'there is a skill to pack');
  assert.deepEqual([...files.keys()].sort(), [...onDisk.map((p) => `unslop-godot/${p}`), 'unslop-godot/LICENSE'].sort());
  for (const rel of onDisk) assert.deepEqual(files.get(`unslop-godot/${rel}`).data, readFileSync(join(SKILL, rel)), rel);
  assert.deepEqual(files.get('unslop-godot/LICENSE').data, readFileSync(join(ROOT, 'LICENSE')));
  for (const must of ['SKILL.md', 'scripts/unslop.mjs', 'scripts/probe/unslop_probe.gd', 'scripts/probe/unslop_playtest.gd',
    'assets/raincut/project.godot', 'assets/raincut/shrine.plan', 'facts/manifest.json', 'references/slop-catalog.md']) {
    assert.ok(files.has(`unslop-godot/${must}`), must);
  }
  assert.ok([...files.keys()].every((n) => n.startsWith('unslop-godot/')), 'one folder at the top, so it unpacks into a single place');
});

test('nothing from the rest of the repository gets in', () => {
  const names = [...unzip(zip(skillEntries())).keys()];
  assert.deepEqual(names.filter((n) => /(^|\/)(tests|tools|docs|examples|evals|\.github|\.git|\.100x|node_modules|dist)\//.test(n)), []);
  assert.deepEqual(names.filter((n) => /\.DS_Store$|\.log$|~$|\.tmp$/.test(n)), []);
  assert.deepEqual(names.filter((n) => /package\.json$/.test(n)), [], 'the skill has no package file, it needs nothing installed');
});

test('the editable Raincut download contains exactly the same project as the skill', () => {
  const project = join(SKILL, 'assets', 'raincut');
  const files = unzip(sourceArchive());
  const names = walk(project).map((path) => relative(project, path).split(sep).join('/')).sort();
  assert.deepEqual([...files.keys()], names.map((name) => 'Raincut/' + name));
  for (const name of names) {
    assert.doesNotMatch(name, /(?:^|\/)\.godot\/|\.(?:aseprite|ase|zip|log|import|uid)$/i);
    assert.deepEqual(files.get('Raincut/' + name).data, readFileSync(join(project, name)), name);
  }
});

test('the Mac packer keeps the executable bit and the notices outside the signed bundle', { skip: process.platform === 'win32' }, (t) => {
  const { root, cleanup } = scratch();
  t.after(cleanup);
  const binary = 'Raincut.app/Contents/MacOS/Raincut';
  const signature = 'Raincut.app/Contents/_CodeSignature/CodeResources';
  mkdirSync(dirname(join(root, binary)), { recursive: true });
  mkdirSync(dirname(join(root, signature)), { recursive: true });
  writeFileSync(join(root, binary), Buffer.from([0, 3, 5, 255]));
  chmodSync(join(root, binary), 0o755);
  assert.throws(() => appArchive(root, 'notices'), /Incomplete Mac export/);
  writeFileSync(join(root, signature), 'signed resources');
  const files = unzip(appArchive(root, 'notices'));
  assert.deepEqual([...files.keys()], ['Licenses.txt', binary, signature]);
  assert.equal(files.get(binary).mode, 0o100755);
  assert.equal(files.get(signature).mode, 0o100644);
  assert.deepEqual(files.get(binary).data, readFileSync(join(root, binary)));
  assert.equal(files.get(signature).data.toString(), 'signed resources');
  assert.equal(files.get('Licenses.txt').data.toString(), 'notices');
});

test('names are sorted, the time is fixed and a script keeps the right to run', () => {
  const names = skillEntries().map((e) => e.name);
  assert.deepEqual(names, [...names].sort());
  const files = unzip(zip(skillEntries()));
  assert.equal(files.get('unslop-godot/scripts/unslop.mjs').mode, 0o100755, 'the command line can be run as a program');
  assert.equal(files.get('unslop-godot/SKILL.md').mode, 0o100644);
  if (process.platform === 'win32') {
    assert.match(git(ROOT, ['ls-files', '--stage', '--', 'skills/unslop-godot/scripts/unslop.mjs']), /^100755 /, 'Git tracks the CLI as executable');
  } else {
    assert.equal(statSync(join(SKILL, 'scripts', 'unslop.mjs')).mode & 0o111, 0o111, 'and it is marked that way in the repository too');
  }
});

test('the same files give the same bytes, and a change in one file changes the package', () => {
  const a = zip(skillEntries());
  const b = zip(skillEntries());
  assert.ok(a.equals(b));
  const changed = skillEntries();
  changed[0] = { ...changed[0], data: Buffer.concat([changed[0].data, Buffer.from('x')]) };
  assert.ok(!zip(changed).equals(a));
});

test('what a machine leaves in a folder is not packed, and a skill without a licence file still packs', () => {
  const t = scratch();
  try {
    const skill = join(t.root, 'skill');
    for (const [rel, body] of Object.entries({ 'SKILL.md': 'a', 'scripts/unslop.mjs': 'b', '.DS_Store': 'junk', 'scripts/.DS_Store': 'junk', 'node_modules/y/index.js': 'c', 'scripts/run.log': 'd', 'notes.md~': 'e', '.git/config': 'f', 'assets/raincut/.godot/editor/layout.cfg': 'cached' })) {
      mkdirSync(join(skill, rel, '..'), { recursive: true });
      writeFileSync(join(skill, rel), body);
    }
    const entries = skillEntries({ skill, license: join(t.root, 'no-such-licence') });
    assert.deepEqual(entries.map((e) => e.name), ['unslop-godot/SKILL.md', 'unslop-godot/scripts/unslop.mjs']);
    assert.equal(entries[1].mode, 0o100755, 'a checkout without execute bits still packages an executable CLI');
  } finally {
    t.cleanup();
  }
});

test('small and empty files are stored, and a file that does not shrink is not made bigger', () => {
  const noise = Buffer.alloc(4096);
  let x = 1;
  for (let i = 0; i < noise.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    noise[i] = x >> 16;
  }
  const files = unzip(zip([
    { name: 'a/empty', data: Buffer.alloc(0), mode: 0o100644 },
    { name: 'a/noise', data: noise, mode: 0o100644 },
    { name: 'a/text', data: Buffer.from('abc'.repeat(1000)), mode: 0o100644 },
    { name: 'a/ünï.txt', data: Buffer.from('names are UTF-8'), mode: 0o100644 },
  ]));
  assert.equal(files.get('a/empty').method, 0);
  assert.equal(files.get('a/noise').method, 0, 'noise does not deflate, so it is stored');
  assert.equal(files.get('a/text').method, 8);
  assert.deepEqual(files.get('a/noise').data, noise);
  assert.deepEqual(files.get('a/ünï.txt').data, Buffer.from('names are UTF-8'));
});

test('buildSkill writes the package where it is told, in a folder that did not exist, and says what is in it', () => {
  const t = scratch();
  try {
    const out = join(t.root, 'deep', 'er', 'x.skill');
    const built = buildSkill({ out });
    assert.equal(built.out, out);
    assert.equal(built.files, skillEntries().length);
    assert.equal(built.bytes, statSync(out).size);
    assert.match(built.sha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(readFileSync(out), zip(skillEntries()));
  } finally {
    t.cleanup();
  }
});

test('the command line: --out, a missing name and an option it does not have', () => {
  const t = scratch();
  try {
    const said = [];
    const complained = [];
    const io = { say: (x) => said.push(x), complain: (x) => complained.push(x), cwd: t.root };
    assert.equal(cli(['--out', 'pack/x.skill'], io), 0);
    assert.ok(existsSync(join(t.root, 'pack', 'x.skill')));
    assert.match(said.join(''), /^pack\/x\.skill: \d+ files, \d+ KB, sha256 [0-9a-f]{16}\n$/);
    assert.equal(cli(['--out'], io), 2);
    assert.equal(cli(['--nope'], io), 2);
    assert.deepEqual(complained, ['build-skill: --out needs a file name\n', 'build-skill: I do not know "--nope". The only option is --out <file>.\n']);
  } finally {
    t.cleanup();
  }
});

test('unpacked into an empty folder, the skill runs: it imports nothing from outside its own folder', async () => {
  const t = scratch();
  try {
    const into = join(t.root, 'agents', 'skills');
    for (const [name, { data }] of unzip(zip(skillEntries()))) {
      const at = join(into, name);
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, data);
    }
    writeFileSync(join(t.root, 'project.godot'), projectGodot('4.2'));
    writeFileSync(join(t.root, 'player.gd'), 'extends Node2D\n\nfunc _process(delta):\n\tposition.x += 2\n');
    const skill = join(into, 'unslop-godot');
    const { main } = await import(pathToFileURL(join(skill, 'scripts', 'lib', 'cli', 'main.mjs')).href);
    const { io } = await import(pathToFileURL(join(skill, 'scripts', 'lib', 'cli', 'io.mjs')).href);
    const out = [];
    const saved = io.out;
    io.out = (chunk) => { out.push(String(chunk)); return true; };
    try {
      assert.equal(await main(['lookup', 'move_and_slide', '--project', t.root]), 0);
      assert.equal(await main(['scan', join(t.root, 'player.gd'), '--project', t.root, '--no-color']), 0, 'a warning does not fail the run');
    } finally {
      io.out = saved;
    }
    const text = out.join('');
    assert.match(text, /move_and_slide is a member of CharacterBody3D, CharacterBody2D in Godot 4\.2/);
    assert.match(text, /4:2 +warning D001 +`position\.x` changes by a fixed amount every frame/);
  } finally {
    t.cleanup();
  }
});
