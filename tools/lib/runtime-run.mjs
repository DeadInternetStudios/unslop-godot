// Run the runtime cases (tests/fixtures/runtime-messages.mjs) on one engine and read what it said.
//
// The engine runs through runGodot: the safe flags, a home of its own and a time limit. One run holds
// every case, so a crash ends the run and is not retried.

import { copyFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeEmptyProject, plain, runGodot } from '../../skills/unslop-godot/scripts/lib/engine/oracle.mjs';
import { CASES, parseSaid, projectFiles } from '../../tests/fixtures/runtime-messages.mjs';

const PROBE = join(dirname(fileURLToPath(import.meta.url)), '..', 'probes', 'runtime-cases.gd');

/** "4.7.2" and "4.7.stable" are both "4.7"; "4.8.stable" is "4.8". */
export const minorOf = (version) => /^(\d+\.\d+)/.exec(String(version))?.[1] ?? String(version);

/**
 * @returns {Promise<{ finished: boolean, why: string|null, said: Map<string, string[]>, output: string }>}
 *   `finished` is false when the engine crashed, ran out of time or was not started; `why` says which.
 */
export async function runRuntimeCases(binary, { cases = CASES, timeoutMs = 240_000 } = {}) {
  const project = makeEmptyProject('runtime');
  try {
    for (const [name, content] of Object.entries(projectFiles(cases))) writeFileSync(join(project.root, name), content);
    copyFileSync(PROBE, join(project.root, 'probe.gd'));
    const run = await runGodot(binary, ['--path', project.root, '--script', 'res://probe.gd'], { cwd: project.root, timeoutMs });
    const output = plain(run.out ?? '');
    const said = parseSaid(output);
    const why = run.refused ? 'not started' : run.crashed ? 'crashed' : run.timedOut ? 'timed out' : !said.has('exit') ? 'stopped before it said "done"' : null;
    return { finished: why === null, why, said, output };
  } finally {
    project.cleanup();
  }
}
