// What git says about the project folder. The fixer asks before it writes: a clean tree means
// `git checkout` is the undo button, and anything else needs a backup.

import { execFileSync } from 'node:child_process';

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 });
}

/** @returns {{ repo: boolean, dirty: boolean, files: string[] }} paths are relative to `root`. */
export function gitState(root) {
  try {
    if (git(root, ['rev-parse', '--is-inside-work-tree']).trim() !== 'true') return { repo: false, dirty: false, files: [] };
    const lines = git(root, ['status', '--porcelain', '--untracked-files=normal', '--', '.']).split('\n').filter(Boolean);
    const files = lines.map((l) => l.slice(3).replace(/^"|"$/g, '')).filter((f) => !f.startsWith('.unslop/'));
    return { repo: true, dirty: files.length > 0, files };
  } catch {
    return { repo: false, dirty: false, files: [] };
  }
}
