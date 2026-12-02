// A sparse, shallow, blobless checkout of godotengine/godot, one tag at a time.
// `git` and `cacheRoot` are shared with tools/fetch-corpus.mjs.
//
// Only the files the facts generators read are fetched (class reference XML,
// the GDScript warning table, the 3 to 4 rename tables, main.cpp), about 13 MB
// per tag and 2 to 4 seconds on a warm connection. Everything lives in a cache
// folder outside the repository.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export const ENGINE_REMOTE = 'https://github.com/godotengine/godot';

export const SPARSE_PATTERNS = [
  '/doc/classes/*.xml',
  '/modules/*/doc_classes/*.xml',
  '/platform/*/doc_classes/*.xml',
  '/modules/gdscript/gdscript_warning.h',
  '/modules/gdscript/gdscript_warning.cpp',
  '/editor/project_upgrade/renames_map_3_to_4.cpp',
  '/editor/renames_map_3_to_4.cpp',
  '/main/main.cpp',
];

/** What the setter generator reads: the C++ of the engine's own classes, about 50 MB per tag. */
export const CODE_PATTERNS = ['/scene/', '/servers/', '/core/', '/modules/'];

export function cacheRoot() {
  if (process.env.UNSLOP_GODOT_CACHE) return process.env.UNSLOP_GODOT_CACHE;
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) return join(process.env.LOCALAPPDATA, 'unslop-godot');
  const base = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(base, 'unslop-godot');
}

/** Run git in `cwd`; throws when it fails. */
export function git(cwd, args, opts = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, ...opts });
}

/** The text of `git ls-remote --tags --refs` for the engine's repository: one `<sha> TAB refs/tags/<name>` line per tag. */
export function listRemoteTags(remote = ENGINE_REMOTE) {
  return git(tmpdir(), ['ls-remote', '--tags', '--refs', remote]);
}

export class EngineSource {
  /**
   * @param dir the cache folder for this checkout
   * @param patterns the paths a checkout brings in (sparse-checkout patterns)
   */
  constructor(dir = join(cacheRoot(), 'godot-src'), { patterns = SPARSE_PATTERNS } = {}) {
    this.dir = dir;
    this.patterns = patterns;
  }

  ensureRepo() {
    if (existsSync(join(this.dir, '.git'))) return;
    mkdirSync(this.dir, { recursive: true });
    git(this.dir, ['init', '-q', '.']);
    git(this.dir, ['remote', 'add', 'origin', ENGINE_REMOTE]);
    git(this.dir, ['config', 'extensions.partialClone', 'origin']);
    git(this.dir, ['config', 'remote.origin.promisor', 'true']);
    git(this.dir, ['config', 'remote.origin.partialclonefilter', 'blob:none']);
    git(this.dir, ['config', 'advice.detachedHead', 'false']);
    git(this.dir, ['sparse-checkout', 'init', '--no-cone']);
    git(this.dir, ['sparse-checkout', 'set', '--no-cone', ...this.patterns]);
  }

  hasTag(tag) {
    try {
      git(this.dir, ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]);
      return true;
    } catch {
      return false;
    }
  }

  /** Make sure `tag` is fetched and checked out. Returns the commit it points at. */
  checkout(tag) {
    this.ensureRepo();
    if (!this.hasTag(tag)) {
      git(this.dir, ['fetch', '-q', '--depth=1', '--filter=blob:none', '--no-tags', 'origin', `refs/tags/${tag}:refs/tags/${tag}`]);
    }
    git(this.dir, ['checkout', '-q', '-f', tag]);
    return git(this.dir, ['rev-parse', `${tag}^{commit}`]).trim();
  }

  /** Make `tag` known without checking anything out. */
  fetchTag(tag) {
    this.ensureRepo();
    if (!this.hasTag(tag)) {
      git(this.dir, ['fetch', '-q', '--depth=1', '--filter=blob:none', '--no-tags', 'origin', `refs/tags/${tag}:refs/tags/${tag}`]);
    }
    return git(this.dir, ['rev-parse', `${tag}^{commit}`]).trim();
  }

  /** `[{ path, text }]` for every file of the tag whose path matches `pattern`, fetched with one request and no checkout. */
  readMatching(tag, pattern) {
    const tree = git(this.dir, ['ls-tree', '-r', tag]);
    const entries = tree.split('\n').map((l) => /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(l)).filter((m) => m && pattern.test(m[2]))
      .map((m) => ({ sha: m[1], path: m[2] }));
    const raw = execFileSync('git', ['cat-file', '--batch'], { cwd: this.dir, input: `${entries.map((e) => e.sha).join('\n')}\n`, maxBuffer: 1 << 29 });
    const files = [];
    let at = 0;
    for (const entry of entries) {
      const nl = raw.indexOf(0x0a, at);
      const [, type, size] = raw.subarray(at, nl).toString('utf8').split(' ');
      if (type !== 'blob') throw new Error(`unexpected object for ${entry.path}`);
      const start = nl + 1;
      files.push({ path: entry.path, text: raw.subarray(start, start + Number(size)).toString('utf8') });
      at = start + Number(size) + 1;
    }
    return files;
  }

  /** `[{ path, text }]` for every checked-out file whose path (from the root of the engine) matches `pattern`. */
  readCheckedOut(pattern) {
    const files = [];
    const walk = (rel) => {
      for (const entry of readdirSync(join(this.dir, rel), { withFileTypes: true })) {
        if (entry.name === '.git') continue;
        const path = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(path);
        else if (entry.isFile() && pattern.test(path)) files.push({ path, text: readFileSync(join(this.dir, path), 'utf8') });
      }
    };
    walk('');
    return files;
  }

  path(...parts) {
    return join(this.dir, ...parts);
  }

  read(rel) {
    return readFileSync(join(this.dir, rel), 'utf8');
  }

  exists(rel) {
    return existsSync(join(this.dir, rel));
  }

  /** Folders that hold class reference XML in the current checkout. */
  docDirs() {
    const out = [{ rel: 'doc/classes', origin: 'core' }];
    for (const group of ['modules', 'platform']) {
      const base = join(this.dir, group);
      if (!existsSync(base)) continue;
      for (const name of readdirSync(base).sort()) {
        const rel = `${group}/${name}/doc_classes`;
        if (existsSync(join(this.dir, rel)) && statSync(join(this.dir, rel)).isDirectory()) {
          out.push({ rel, origin: `${group}/${name}` });
        }
      }
    }
    return out;
  }
}
