// The throw-away copy an engine run works in. No engine runs here.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lib } from './helpers.mjs';

const { makeSandbox } = await lib('engine/oracle.mjs');

function project() {
  const root = mkdtempSync(join(tmpdir(), 'unslop-sandbox-src-'));
  writeFileSync(join(root, 'project.godot'), 'config_version=5\n');
  writeFileSync(join(root, 'main.gd'), 'extends Node\n');
  // A raw asset pack the engine never reads: it must not be copied.
  mkdirSync(join(root, 'packs', 'raw', 'deep'), { recursive: true });
  writeFileSync(join(root, 'packs', '.gdignore'), '');
  writeFileSync(join(root, 'packs', 'raw', 'deep', 'big.wav'), 'x');
  // A folder the engine does read, made read-only the way unpacked archives often are.
  mkdirSync(join(root, 'locked', 'inner'), { recursive: true });
  writeFileSync(join(root, 'locked', 'inner', 'a.gd'), 'extends Node\n');
  chmodSync(join(root, 'locked', 'inner'), 0o555);
  chmodSync(join(root, 'locked'), 0o555);
  return root;
}

function release(root) {
  chmodSync(join(root, 'locked'), 0o755);
  chmodSync(join(root, 'locked', 'inner'), 0o755);
  rmSync(root, { recursive: true, force: true });
}

test('the copy leaves out raw asset packs with a .gdignore', () => {
  const root = project();
  const sandbox = makeSandbox(root);
  try {
    assert.ok(existsSync(join(sandbox.root, 'main.gd')));
    assert.ok(existsSync(join(sandbox.root, 'locked', 'inner', 'a.gd')));
    assert.ok(!existsSync(join(sandbox.root, 'packs')), 'the .gdignore folder was copied');
  } finally {
    sandbox.cleanup();
    release(root);
  }
});

test('a project root is always copied, even with a .gdignore or a cache name', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-root-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ['game', 'node_modules']) {
    const root = join(dir, name);
    mkdirSync(root);
    writeFileSync(join(root, 'project.godot'), 'config_version=5\n');
    if (name === 'game') writeFileSync(join(root, '.gdignore'), '');
    const sandbox = makeSandbox(root);
    t.after(() => sandbox.cleanup());
    assert.ok(existsSync(join(sandbox.root, 'project.godot')));
  }
});

test('literal loads can still reach ignored files and their own dependencies', (t) => {
  const root = project();
  t.after(() => release(root));
  writeFileSync(join(root, 'main.gd'), 'extends Node\nconst Base = preload("res://packs/Ship Base.gd")\n');
  writeFileSync(join(root, 'packs', 'Ship Base.gd'), "extends 'raw/model.gd'\n");
  writeFileSync(join(root, 'packs', 'raw', 'model.gd'), 'extends RefCounted\nconst base = "res://packs/Ship Base.gd"\n');
  const sandbox = makeSandbox(root);
  t.after(() => sandbox.cleanup());
  assert.deepEqual(sandbox.ignoredDirs, ['packs']);
  for (const rel of ['.gdignore', 'Ship Base.gd', 'raw/model.gd']) {
    assert.equal(readFileSync(join(sandbox.root, 'packs', rel), 'utf8'), readFileSync(join(root, 'packs', rel), 'utf8'));
  }
  assert.ok(!existsSync(join(sandbox.root, 'packs/raw/deep/big.wav')));
});

const posix = process.platform !== 'win32';
test('absolute and relative internal links resolve within the copy even when the project root is a link', { skip: !posix }, (t) => {
  const root = project();
  t.after(() => release(root));
  const links = mkdtempSync(join(tmpdir(), 'unslop-alias-'));
  t.after(() => rmSync(links, { recursive: true, force: true }));
  symlinkSync(root, join(links, 'My Project'));
  writeFileSync(join(root, 'real override.cfg'), '[display]\n');
  symlinkSync('real override.cfg', join(root, 'override.cfg'));
  symlinkSync(join(root, 'locked'), join(root, 'shared data'));
  mkdirSync(join(root, '.claude'));
  symlinkSync(links, join(root, '.claude', 'skills'));
  const sandbox = makeSandbox(join(links, 'My Project'));
  t.after(() => sandbox.cleanup());
  assert.equal(realpathSync(join(sandbox.root, 'override.cfg')), realpathSync(join(sandbox.root, 'real override.cfg')));
  assert.equal(realpathSync(join(sandbox.root, 'shared data/inner/a.gd')), realpathSync(join(sandbox.root, 'locked/inner/a.gd')));
  assert.notEqual(realpathSync(join(sandbox.root, 'override.cfg')), realpathSync(join(root, 'override.cfg')));
  writeFileSync(join(sandbox.root, 'override.cfg'), 'copy only');
  assert.equal(readFileSync(join(root, 'real override.cfg'), 'utf8'), '[display]\n');
  assert.ok(!existsSync(join(sandbox.root, '.claude/skills')));
});

test('external targets and dangling links are refused with the path before starting Godot', { skip: !posix }, (t) => {
  for (const target of ['..', 'missing.cfg']) {
    const root = project();
    t.after(() => release(root));
    symlinkSync(target, join(root, 'unsafe link'));
    assert.throws(() => makeSandbox(root), /unsafe link.*(outside|resolve)/i);
  }
});

test('cleanup removes a copy whose folders came over read-only', () => {
  const root = project();
  const sandbox = makeSandbox(root);
  try {
    assert.doesNotThrow(() => sandbox.cleanup());
    assert.ok(!existsSync(sandbox.dir), 'the copy is still in the temp folder');
  } finally {
    release(root);
  }
});
