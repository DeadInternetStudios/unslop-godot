// Shared paths and small helpers for the test files.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL = join(ROOT, 'skills', 'unslop-godot');
export const LIB = join(SKILL, 'scripts', 'lib');
export const CLI = join(SKILL, 'scripts', 'unslop.mjs');
export const FIXTURES = join(ROOT, 'tests', 'fixtures');

export const lib = (rel) => import(join(LIB, rel));

/**
 * Run the command line in this process and hand back what it printed.
 * `cwd` is where it believes it was started (the project, for commands that look for one).
 */
export async function runCli(argv, { cwd } = {}) {
  const { main } = await lib('cli/main.mjs');
  const out = [];
  const err = [];
  const writeOut = process.stdout.write;
  const writeErr = process.stderr.write;
  const before = process.cwd();
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = (chunk) => { err.push(String(chunk)); return true; };
  try {
    if (cwd) process.chdir(cwd);
    const code = await main(argv);
    return { code, out: out.join(''), err: err.join('') };
  } finally {
    process.stdout.write = writeOut;
    process.stderr.write = writeErr;
    process.chdir(before);
  }
}
