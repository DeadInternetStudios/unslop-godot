import assert from 'node:assert/strict';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { test } from 'node:test';
import { lib, runCli, SKILL } from './helpers.mjs';

const { newGame } = await lib('cli/commands/new.mjs');
const FILES = {
  '.gitignore': '.godot/\n',
  LICENSE: 'starter license\n',
  'art/sprite.bin': Buffer.from([0, 0x4a, 0xff]),
  'art/sprite.bin.import': 'import settings and resource UID\n',
  'main.gd': 'extends Node\n',
  'main.gd.uid': 'uid://example\n',
  'project.godot': 'config_version=5\n',
};
const EXCLUDED = [
  '.godot', '.import', '.agents', '.claude', '.cursor', '.codex', '.unslop', '.git', 'art/.godot', 'art/.codex',
];

function tempFolder(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'unslop-new-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function starter(t) {
  const root = tempFolder(t);
  const source = join(root, 'bundled starter');
  for (const [name, content] of Object.entries(FILES)) {
    const path = join(source, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  for (const name of EXCLUDED) {
    const path = join(source, name);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'local-data'), 'leave behind');
  }
  async function run(argv, options = {}) {
    const output = [];
    const code = await newGame(argv, { source, out: (chunk) => output.push(chunk), ...options });
    return { code, out: output.join('') };
  }
  return { root, source, run };
}

function linkFolder(target, link) {
  symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}

test('new copies an editable starter and omits caches and agent folders', async (t) => {
  const { root, source, run } = starter(t);
  const dest = join(root, 'new parent', 'Raincut with spaces');
  const result = await run([dest, '--json']);
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.out), {
    project: dest,
    template: 'raincut',
    dry_run: false,
    files: Object.keys(FILES).sort(),
    project_file: join(dest, 'project.godot'),
  });
  for (const name of Object.keys(FILES)) assert.deepEqual(readFileSync(join(dest, name)), readFileSync(join(source, name)), name);
  for (const name of EXCLUDED) assert.equal(existsSync(join(dest, name)), false, name);
  writeFileSync(join(dest, 'main.gd'), 'extends Node2D\n');
  assert.equal(readFileSync(join(source, 'main.gd'), 'utf8'), FILES['main.gd']);
});

test('new uses an existing empty folder and gives opening and playtest instructions', async (t) => {
  const { root, run } = starter(t);
  const dest = join(root, 'Empty game folder');
  mkdirSync(dest);
  const original = lstatSync(dest).ino;
  const result = await run([dest]);
  assert.equal(result.code, 0);
  assert.equal(lstatSync(dest).ino, original);
  assert.match(result.out, /Open "[^"]+project\.godot" in Godot/);
  assert.match(result.out, / playtest "[^"]+Empty game folder"/);
  await assert.rejects(run([dest]), /is not empty/);
});

test('new --dry-run plans the same files without creating folders or writing into an empty folder', async (t) => {
  const { root, run } = starter(t);
  const missing = join(root, 'missing parent', 'game');
  const result = await run(['--dry-run', missing, '--json']);
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.out), {
    project: missing,
    template: 'raincut',
    dry_run: true,
    files: Object.keys(FILES).sort(),
    project_file: join(missing, 'project.godot'),
  });
  assert.equal(existsSync(dirname(missing)), false);
  const empty = join(root, 'empty');
  mkdirSync(empty);
  assert.match((await run([empty, '--dry-run'])).out, /Would copy Raincut/);
  assert.deepEqual(readdirSync(empty), []);
});

test('new refuses missing arguments, extra folders and unsupported options', async (t) => {
  const { root, run } = starter(t);
  const dest = join(root, 'untouched');
  await assert.rejects(run([]), /new needs an empty or new folder/);
  await assert.rejects(run(['']), /new needs an empty or new folder/);
  await assert.rejects(run([dest, 'extra']), /new takes one folder/);
  await assert.rejects(run([dest, '--project', root]), /unknown option --project/);
  assert.equal(existsSync(dest), false);
});

test('new refuses a nonempty directory, a file, and both live and dangling destination links', async (t) => {
  const { root, run } = starter(t);
  const nonempty = join(root, 'existing');
  mkdirSync(nonempty);
  const file = join(nonempty, '.keep');
  writeFileSync(file, 'user data');
  const empty = join(root, 'empty');
  mkdirSync(empty);
  const linked = join(root, 'linked');
  linkFolder(empty, linked);
  const absent = join(root, 'absent');
  const dangling = join(root, 'dangling');
  linkFolder(absent, dangling);

  await assert.rejects(run([nonempty]), /is not empty/);
  await assert.rejects(run([nonempty, '--dry-run']), /is not empty/);
  await assert.rejects(run([file]), /is not a folder/);
  await assert.rejects(run([join(file, 'parent', 'game')]), /ENOTDIR|not a folder/);
  await assert.rejects(run([linked + sep]), /is a symbolic link/);
  await assert.rejects(run([dangling]), /is a symbolic link/);
  assert.deepEqual(readdirSync(nonempty), ['.keep']);
  assert.deepEqual(readdirSync(empty), []);
  assert.equal(existsSync(absent), false);
  assert.equal(readFileSync(file, 'utf8'), 'user data');
});

test('new cannot copy inside its source, including through an aliased parent', async (t) => {
  const { root, source, run } = starter(t);
  const alias = join(root, 'alias for starter');
  linkFolder(source, alias);
  await assert.rejects(run([join(source, 'direct', 'game')]), /outside the bundled Raincut template/);
  await assert.rejects(run([join(alias, 'aliased', 'game')]), /outside the bundled Raincut template/);
  assert.equal(existsSync(join(source, 'direct')), false);
  assert.equal(existsSync(join(source, 'aliased')), false);
});

test('new diagnoses a missing bundle and refuses links in the template before writing', async (t) => {
  const { root, source, run } = starter(t);
  const dest = join(root, 'untouched', 'game');
  await assert.rejects(run([dest], { source: join(root, 'missing bundle') }), /template folder is missing/);
  rmSync(join(source, 'project.godot'));
  await assert.rejects(run([dest]), /template is missing project\.godot/);
  writeFileSync(join(source, 'project.godot'), FILES['project.godot']);
  linkFolder(root, join(source, 'linked folder'));
  await assert.rejects(run([dest]), /unsupported entry at linked folder/);
  assert.equal(existsSync(dirname(dest)), false);
});

test('new removes its files and new folders after a partial copy fails', async (t) => {
  const { root, run } = starter(t);
  const dest = join(root, 'new parent', 'game');
  await assert.rejects(run([dest], {
    copyFile(from, to, mode) {
      if (basename(from) === 'project.godot') {
        assert.ok(existsSync(join(dest, 'LICENSE')));
        throw new Error('test copy stopped');
      }
      copyFileSync(from, to, mode);
    },
  }), /test copy stopped/);
  assert.equal(existsSync(dirname(dest)), false);
});

test('new leaves a concurrently created file in place after an exclusive copy fails', async (t) => {
  const { root, run } = starter(t);
  const dest = join(root, 'existing empty folder');
  mkdirSync(dest);
  await assert.rejects(run([dest], {
    copyFile(from, to, mode) {
      if (basename(to) === 'project.godot') writeFileSync(to, 'user project');
      copyFileSync(from, to, mode);
    },
  }), /EEXIST/);
  assert.deepEqual(readdirSync(dest), ['project.godot']);
  assert.equal(readFileSync(join(dest, 'project.godot'), 'utf8'), 'user project');
});

test('CLI new uses its bundled Raincut sources from another working directory', async (t) => {
  const root = tempFolder(t);
  const result = await runCli(['new', 'Raincut From CLI', '--json'], { cwd: root });
  assert.equal(result.code, 0);
  assert.equal(result.err, '');
  const doc = JSON.parse(result.out);
  assert.equal(doc.project, join(root, 'Raincut From CLI'));
  assert.match(readFileSync(doc.project_file, 'utf8'), /config\/name="Raincut"/);
  assert.ok(doc.files.includes('project.godot'));
  assert.ok(doc.files.some((path) => path.endsWith('.tscn')));
  assert.ok(doc.files.includes('LICENSE'));
  assert.deepEqual(readFileSync(join(doc.project, 'LICENSE')), readFileSync(join(SKILL, 'assets', 'raincut', 'LICENSE')));
});
