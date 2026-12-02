// A copy of the project's text files, kept inside the project in `.unslop/backups/<time>/`.
// `fix` needs one when git cannot be the undo button (no git, or uncommitted work).
// `.unslop/` ignores itself, so it never shows up in `git status`.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';

const KEEP = new Set(['.gd', '.tscn', '.tres', '.gdshader', '.gdshaderinc', '.cfg', '.gdextension']);
const SKIP_DIRS = new Set(['.git', '.godot', '.unslop', '.import', 'node_modules', 'addons', '.mono', '.vs', '.idea', '.vscode']);

export const BACKUP_DIR = join('.unslop', 'backups');

export function rawHash(buffer) {
  return createHash('sha1').update(buffer).digest('hex');
}

function wanted(name) {
  if (name === 'project.godot') return true;
  const dot = name.lastIndexOf('.');
  return dot !== -1 && KEEP.has(name.slice(dot));
}

function* walk(root, dir = root) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) yield* walk(root, abs); } else if (e.isFile() && wanted(e.name)) yield abs;
  }
}

/** sha1 of each file's bytes, by path relative to the project. Missing files are left out. */
export function rawHashes(root, rels) {
  const out = {};
  for (const rel of rels) {
    try { out[rel] = rawHash(readFileSync(join(root, rel))); } catch { /* gone */ }
  }
  return out;
}

export function listBackups(root) {
  const dir = join(root, BACKUP_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => existsSync(join(dir, n, 'manifest.json'))).sort().reverse();
}

export function readManifest(root, stamp) {
  return JSON.parse(readFileSync(join(root, BACKUP_DIR, stamp, 'manifest.json'), 'utf8'));
}

/**
 * Copy every script, scene, resource, shader and project.godot. Returns { stamp, dir, count }.
 * `files` (paths relative to `root`) limits it to those: loose files sit in a folder of unrelated things.
 */
export function createBackup(root, { now = new Date(), tool = 'unslop-godot', files: only = null } = {}) {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const dir = join(root, BACKUP_DIR, stamp);
  mkdirSync(join(dir, 'files'), { recursive: true });
  writeFileSync(join(root, '.unslop', '.gitignore'), '*\n');
  const files = {};
  for (const abs of only ? only.map((rel) => join(root, rel)).filter((f) => existsSync(f)) : walk(root)) {
    const rel = relative(root, abs).split(sep).join('/');
    const target = join(dir, 'files', rel);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(abs, target);
    files[rel] = rawHash(readFileSync(abs));
  }
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify({ tool, createdAt: now.toISOString(), files }, null, 2)}\n`);
  return { stamp, dir, count: Object.keys(files).length };
}

/** The newest backup that holds exactly the current bytes of every file in `hashes`, or null. */
export function backupCovers(root, hashes) {
  const rels = Object.keys(hashes);
  if (!rels.length) return null;
  for (const stamp of listBackups(root)) {
    let manifest;
    try { manifest = readManifest(root, stamp); } catch { continue; }
    if (rels.every((rel) => manifest.files[rel] === hashes[rel])) return stamp;
  }
  return null;
}

function writeAtomic(abs, data) {
  const tmp = `${abs}.unslop-tmp-${process.pid}`;
  writeFileSync(tmp, data);
  try { renameSync(tmp, abs); } catch (err) { try { writeFileSync(abs, data); } catch { throw err; } }
}

/** Put back every file whose bytes differ from the backup. Newer files stay. */
export function restoreBackup(root, stamp = listBackups(root)[0]) {
  if (!stamp) throw new Error('there is no backup to restore');
  if (stamp !== basename(stamp) || !existsSync(join(root, BACKUP_DIR, stamp, 'manifest.json'))) throw new Error(`there is no backup called ${stamp}`);
  const manifest = readManifest(root, stamp);
  const restored = [];
  for (const rel of Object.keys(manifest.files)) {
    const abs = join(root, rel);
    const saved = readFileSync(join(root, BACKUP_DIR, stamp, 'files', rel));
    let current = null;
    try { current = readFileSync(abs); } catch { /* deleted since */ }
    if (current && current.equals(saved)) continue;
    mkdirSync(dirname(abs), { recursive: true });
    writeAtomic(abs, saved);
    restored.push(rel);
  }
  return { stamp, restored };
}
