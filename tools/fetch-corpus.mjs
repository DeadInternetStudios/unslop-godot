#!/usr/bin/env node
// Fetch the official demo projects (godotengine/godot-demo-projects) as a corpus the rules are
// tested against: the text files only (scripts, scenes, resources, shaders, project files), one
// folder per branch, about 10 MB each. Every other file of the repository is made as an empty file
// at its own path, so that a scene's `res://art/hero.png` still resolves: the rules that ask whether
// a file is there get the right answer, and nothing reads the pictures and sounds.
//
//   node tools/fetch-corpus.mjs [branch ...]      default: 4.2 4.3 master
//
// They land in <cache>/corpus/demos-<branch> (`~/.cache/unslop-godot` unless UNSLOP_GODOT_CACHE
// says otherwise). `tools/scan-corpus.mjs` and `tools/mutate-agree.mjs` read them.

import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cacheRoot, git } from './lib/engine-source.mjs';

const REMOTE = 'https://github.com/godotengine/godot-demo-projects';
const PATTERNS = ['*.gd', '*.tscn', '*.tres', '*.gdshader', '*.gdshaderinc', 'project.godot', '*.cfg'];

/** Folders under `dir` that hold a project.godot, and how many scripts they hold between them. */
function count(dir) {
  let projects = 0;
  let scripts = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      if (e.isDirectory()) walk(join(d, e.name));
      else if (e.name === 'project.godot') projects++;
      else if (e.name.endsWith('.gd')) scripts++;
    }
  };
  walk(dir);
  return { projects, scripts };
}

/** Make an empty file for each file of the checked-out tree that the sparse patterns left out. Returns how many. */
function placeholders(dir) {
  let made = 0;
  for (const name of git(dir, ['ls-tree', '-r', '--name-only', '-z', 'FETCH_HEAD']).split('\0').filter(Boolean)) {
    const file = join(dir, name);
    if (existsSync(file)) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '');
    made++;
  }
  return made;
}

const branches = process.argv.slice(2);
for (const branch of branches.length ? branches : ['4.2', '4.3', 'master']) {
  const dir = join(cacheRoot(), 'corpus', `demos-${branch}`);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, '.git'))) {
    git(dir, ['init', '-q', '.']);
    git(dir, ['remote', 'add', 'origin', REMOTE]);
    git(dir, ['config', 'extensions.partialClone', 'origin']);
    git(dir, ['config', 'remote.origin.promisor', 'true']);
    git(dir, ['config', 'remote.origin.partialclonefilter', 'blob:none']);
    git(dir, ['config', 'advice.detachedHead', 'false']);
    git(dir, ['sparse-checkout', 'init', '--no-cone']);
    git(dir, ['sparse-checkout', 'set', '--no-cone', ...PATTERNS]);
  }
  git(dir, ['fetch', '-q', '--depth=1', '--filter=blob:none', '--no-tags', 'origin', branch]);
  git(dir, ['checkout', '-q', '-f', 'FETCH_HEAD']);
  const empty = placeholders(dir);
  const { projects, scripts } = count(dir);
  console.log(`${branch.padEnd(7)} ${projects} projects, ${scripts} scripts, ${empty} other files left empty  ${dir}`);
}
