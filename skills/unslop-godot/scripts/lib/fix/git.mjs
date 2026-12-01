// What git says about the project folder. The fixer asks before it writes: a clean tree means
// `git checkout` is the undo button, and anything else needs a backup. `scan --changed` asks which
// files the last edits touched.

import { execFileSync } from 'node:child_process';

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 });
}

/**
 * `git status` for the folder, as `{ status, path }` with the path relative to `root` (git prints it
 * relative to the top of the repository, and a project can sit in a folder of one).
 */
function statusEntries(root, untracked) {
  const prefix = git(root, ['rev-parse', '--show-prefix']).trim();
  const raw = git(root, ['status', '--porcelain', '-z', `--untracked-files=${untracked}`, '--', '.']).split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const status = raw[i].slice(0, 2);
    let path = raw[i].slice(3);
    if (status[0] === 'R' || status[0] === 'C') i++; // the next entry is the name it had before
    if (prefix && path.startsWith(prefix)) path = path.slice(prefix.length);
    out.push({ status, path });
  }
  return out;
}

/** @returns {{ repo: boolean, dirty: boolean, files: string[] }} paths are relative to `root`. */
export function gitState(root) {
  try {
    if (git(root, ['rev-parse', '--is-inside-work-tree']).trim() !== 'true') return { repo: false, dirty: false, files: [] };
    const files = statusEntries(root, 'normal').map((e) => e.path).filter((f) => !f.startsWith('.unslop/'));
    return { repo: true, dirty: files.length > 0, files };
  } catch {
    return { repo: false, dirty: false, files: [] };
  }
}

/**
 * The files that differ from the last commit or are new, one by one (a new folder is listed by its
 * files), relative to `root`. Null when `root` is not in a git repository or git is not there.
 */
export function changedFiles(root) {
  try {
    if (git(root, ['rev-parse', '--is-inside-work-tree']).trim() !== 'true') return null;
    return statusEntries(root, 'all').filter((e) => !e.status.includes('D')).map((e) => e.path).filter((f) => !f.startsWith('.unslop/'));
  } catch {
    return null;
  }
}

/** The top folder of the git repository that holds `dir`, or null when there is none. */
export function repoRoot(dir) {
  try {
    return git(dir, ['rev-parse', '--show-toplevel']).trim() || null;
  } catch {
    return null;
  }
}
