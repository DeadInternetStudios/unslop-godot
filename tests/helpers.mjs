// Shared paths and small helpers for the test files.

import { chmodSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL = join(ROOT, 'skills', 'unslop-godot');
export const LIB = join(SKILL, 'scripts', 'lib');
export const CLI = join(SKILL, 'scripts', 'unslop.mjs');
export const FIXTURES = join(ROOT, 'tests', 'fixtures');

export const lib = (rel) => import(pathToFileURL(join(LIB, rel)).href);

// A scan writes `.unslop/state.json` into the project it scans. A test that scans a folder of this
// repository must not leave that behind, so the tests run without it. The tests of the session file
// delete the variable and work on a copy of a project.
process.env.UNSLOP_NO_STATE ??= '1';

/** Run `fn` with the session file switched on: the tests of the session itself, in a copy of a project. */
export async function withState(fn) {
  const saved = process.env.UNSLOP_NO_STATE;
  delete process.env.UNSLOP_NO_STATE;
  try {
    return await fn();
  } finally {
    if (saved === undefined) delete process.env.UNSLOP_NO_STATE;
    else process.env.UNSLOP_NO_STATE = saved;
  }
}

/**
 * Run the command line in this process and hand back what it printed.
 * `cwd` is where it believes it was started (the project, for commands that look for one).
 * Output goes through the commands' `io` object, so the test runner's own reports are not caught.
 */
export async function runCli(argv, { cwd } = {}) {
  const { main } = await lib('cli/main.mjs');
  const { io } = await lib('cli/io.mjs');
  const out = [];
  const err = [];
  const saved = { out: io.out, err: io.err };
  const before = process.cwd();
  io.out = (chunk) => { out.push(String(chunk)); return true; };
  io.err = (chunk) => { err.push(String(chunk)); return true; };
  try {
    if (cwd) process.chdir(cwd);
    const code = await main(argv);
    return { code, out: out.join(''), err: err.join('') };
  } finally {
    io.out = saved.out;
    io.err = saved.err;
    process.chdir(before);
  }
}

/**
 * A stand-in for the Godot executable, for tests that must not start an engine. It answers
 * `--version`, does nothing for `--import`, and for the checking run prints `output` after a
 * `@@UNSLOP_FILE@@` line for every file in the manifest. When the run finds an override.cfg in
 * its folder it copies it to `$FAKE_COPY`, and it writes its arguments to `$FAKE_ARGS`.
 * POSIX shells only; callers skip on Windows.
 */
export function fakeGodot(dir, { version = '4.2.2.stable.official.abc123', output = '', sleep = 0 } = {}) {
  const canned = join(dir, 'canned.txt');
  const script = join(dir, 'godot');
  writeFileSync(canned, output);
  writeFileSync(script, `#!/bin/sh
case "$*" in
  *--version*) echo "${version}"; exit 0;;
  *--import*) exit 0;;
esac
[ -n "$FAKE_ARGS" ] && echo "$*" >> "$FAKE_ARGS"
[ -f override.cfg ] && [ -n "$FAKE_COPY" ] && cp override.cfg "$FAKE_COPY"
${sleep ? `sleep ${sleep}` : ''}
manifest=""
for a in "$@"; do case "$a" in *manifest.txt) manifest="$a";; esac; done
if [ -n "$manifest" ]; then
  while IFS= read -r p; do echo "@@UNSLOP_FILE@@ $p"; done < "$manifest"
fi
cat "${canned}"
echo "@@UNSLOP_DONE@@"
`);
  chmodSync(script, 0o755);
  return script;
}
