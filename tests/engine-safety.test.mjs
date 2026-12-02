// Every engine run must be one that cannot open a window, make a sound, show a native dialog
// or leave anything behind. These tests run `runGodot` against a stand-in program, never the engine.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, test } from 'node:test';
import { lib } from './helpers.mjs';

const { SAFE_FLAGS, findGodotBinaries, isolatedEnv, resetEngineHealth, runGodot } = await lib('engine/oracle.mjs');

const posix = process.platform !== 'win32';
const dirs = [];

function standIn(script) {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-standin-'));
  dirs.push(dir);
  const bin = join(dir, 'fake-godot');
  writeFileSync(bin, `#!/bin/sh\n${script}\n`);
  chmodSync(bin, 0o755);
  return { bin, dir };
}

afterEach(() => {
  resetEngineHealth();
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});

test('every run starts with the flags that keep the engine out of sight and out of earshot', { skip: !posix }, async () => {
  const { bin } = standIn('echo "ARGS $*"');
  const res = await runGodot(bin, ['--path', '/x', '--script', 'a.gd']);
  const args = /ARGS (.*)/.exec(res.out)[1].split(' ');
  assert.deepEqual(args.slice(0, SAFE_FLAGS.length), SAFE_FLAGS);
  assert.deepEqual(args.slice(SAFE_FLAGS.length), ['--path', '/x', '--script', 'a.gd']);
  assert.ok(SAFE_FLAGS.join(' ').includes('--xr-mode off'));
  assert.ok(SAFE_FLAGS.join(' ').includes('--headless'));
});

test('a run gets a home of its own, and it is gone afterwards', { skip: !posix }, async () => {
  const { bin } = standIn('echo "HOME=$HOME"; echo "CF=$CFFIXED_USER_HOME"; mkdir -p "$HOME/Library/Application Support/Godot" && echo x > "$HOME/Library/Application Support/Godot/marker"');
  const first = await runGodot(bin, []);
  const second = await runGodot(bin, []);
  const home = (r) => /HOME=(.*)/.exec(r.out)[1];
  const cf = (r) => /CF=(.*)/.exec(r.out)[1];
  assert.equal(home(first), cf(first));
  assert.notEqual(home(first), home(second));
  assert.notEqual(home(first), homedir());
  assert.ok(home(first).startsWith(join(tmpdir(), 'unslop-home-')) || home(first).includes('unslop-home-'));
  assert.ok(!existsSync(home(first)));
  assert.ok(!existsSync(home(second)));
});

test('what the engine writes to its home never reaches the real one', { skip: !posix }, async () => {
  const marker = `unslop-marker-${process.pid}`;
  const { bin } = standIn(`mkdir -p "$HOME/Library/Saved Application State/${marker}" && echo x > "$HOME/Library/Saved Application State/${marker}/windows.plist"`);
  await runGodot(bin, []);
  const real = join(homedir(), 'Library', 'Saved Application State');
  assert.ok(!existsSync(join(real, marker)));
});

test('the real home can be asked for by name, and only then', { skip: !posix }, async () => {
  const { bin } = standIn('echo "HOME=$HOME"');
  const res = await runGodot(bin, [], { isolate: false });
  assert.equal(/HOME=(.*)/.exec(res.out)[1], process.env.HOME);
});

test('on macOS the home that counts for saved window state follows CFFIXED_USER_HOME, not HOME', { skip: process.platform !== 'darwin' }, () => {
  const home = mkdtempSync(join(tmpdir(), 'unslop-nshome-'));
  dirs.push(home);
  const ask = (env) => spawnSync('osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("Foundation"); $.NSHomeDirectory().js'], { env: { ...process.env, ...env }, encoding: 'utf8' }).stdout.trim();
  assert.equal(ask(isolatedEnv(home)), home);
  assert.notEqual(ask({ HOME: home }), home, 'HOME alone is ignored; if this fails, macOS changed and isolatedEnv needs a new lever');
});

test('the first crash ends engine use for the process, so crashes cannot pile up', { skip: !posix }, async () => {
  const { bin, dir } = standIn(`echo run >> "${'$'}(dirname "$0")/starts"; echo "handle_crash: Program crashed with signal 11"; exit 1`);
  const first = await runGodot(bin, []);
  assert.equal(first.crashed, true);
  const second = await runGodot(bin, []);
  assert.equal(second.refused, true);
  assert.match(second.out, /crashed earlier/);
  assert.equal(readFileSync(join(dir, 'starts'), 'utf8').trim().split('\n').length, 1, 'the second run must not start the program');
});

// SIGKILL, not SIGSEGV or SIGABRT: macOS writes a crash report for those, and a test must not leave one behind.
test('a run killed by a signal that it did not get from us counts as a crash', { skip: !posix }, async () => {
  const { bin } = standIn('kill -KILL $$');
  const res = await runGodot(bin, []);
  assert.equal(res.crashed, true);
  assert.equal(res.signal, 'SIGKILL');
});

test('a plain failure is not a crash', { skip: !posix }, async () => {
  const { bin } = standIn('echo "SCRIPT ERROR: Parse Error: nope"; exit 1');
  const res = await runGodot(bin, []);
  assert.equal(res.crashed, false);
  assert.equal(res.code, 1);
  const again = await runGodot(bin, []);
  assert.equal(again.refused, false);
});

test('a run over its time is stopped and nothing keeps running', { skip: !posix }, async () => {
  const { bin } = standIn('echo "PID $$"; sleep 30');
  // The stand-in must have time to print its pid before the timeout, even when other suites hog the machine.
  const res = await runGodot(bin, [], { timeoutMs: 1500, killGraceMs: 200 });
  assert.equal(res.timedOut, true);
  assert.equal(res.crashed, false);
  const pid = Number(/PID (\d+)/.exec(res.out)[1]);
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  assert.equal(alive, false);
});

test('a run that ignores the polite stop is killed after the grace period', { skip: !posix }, async () => {
  const { bin } = standIn('trap "" TERM; echo "PID $$"; while true; do sleep 1; done');
  const started = Date.now();
  const res = await runGodot(bin, [], { timeoutMs: 1500, killGraceMs: 300 });
  assert.equal(res.timedOut, true);
  assert.ok(Date.now() - started < 8000);
  const pid = Number(/PID (\d+)/.exec(res.out)[1]);
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  assert.equal(alive, false);
});

// The temp folder is shared with whatever else runs on the machine, so this test points TMPDIR at a folder of its own.
test('no temporary home is left in the temp folder after a run', { skip: !posix }, async () => {
  const mine = mkdtempSync(join(tmpdir(), 'unslop-private-tmp-'));
  dirs.push(mine);
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = mine;
  try {
    const { bin } = standIn('exit 0');
    await runGodot(bin, []);
    await runGodot(bin, [], { timeoutMs: 50 });
    assert.deepEqual(readdirSync(mine).filter((n) => n.startsWith('unslop-home-')), []);
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  }
});

test('looking up an engine version gives it a home of its own too', { skip: !posix }, () => {
  const { bin, dir } = standIn('echo "$CFFIXED_USER_HOME" > "$(dirname "$0")/seen-home"; echo "4.9.9.stable.official.abcdef123"');
  const found = findGodotBinaries({ explicit: bin, search: false }).find((b) => b.path === bin);
  assert.equal(found?.version, '4.9.9');
  const seen = readFileSync(join(dir, 'seen-home'), 'utf8').trim();
  assert.ok(seen.includes('unslop-home-'));
  assert.notEqual(seen, process.env.CFFIXED_USER_HOME ?? homedir());
  assert.ok(!existsSync(seen));
});

test('a file that is not an engine is reported, not dropped without a word', { skip: !posix }, () => {
  const { bin } = standIn('exit 3');
  const skipped = [];
  const found = findGodotBinaries({ explicit: bin, search: false, onSkip: (path, why) => skipped.push([path, why]) });
  assert.ok(!found.some((b) => b.path === bin));
  assert.deepEqual(skipped.filter(([p]) => p === bin).map(([, why]) => why), ['--version exited with 3']);
});

// The lesson of the "Godot quit unexpectedly" loop, kept in structure: an engine is started by
// runGodot or by the version lookup next to it, so every start has the safe flags, a home of
// its own and a crash stop. Nothing else may start a process other than git.
test('only the engine module starts engines', () => {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  const allowed = new Set([
    'skills/unslop-godot/scripts/lib/engine/oracle.mjs',
    'skills/unslop-godot/scripts/lib/fix/git.mjs',
    'tools/lib/engine-source.mjs',
    'tests/engine-safety.test.mjs',
    'tests/fix.test.mjs',
  ]);
  const skip = new Set(['node_modules', '.git', '.godot', '.unslop', '.100x']);
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name)) continue;
      const full = join(dir, name);
      if (lstatSync(full).isSymbolicLink()) continue; // .agents/skills and .claude/skills link to the one copy under skills/
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(mjs|js|cjs)$/.test(name) && /child_process/.test(readFileSync(full, 'utf8'))) {
        const rel = relative(root, full).split('\\').join('/');
        if (!allowed.has(rel)) offenders.push(rel);
      }
    }
  };
  walk(root);
  assert.deepEqual(offenders, [], 'start engines through runGodot in engine/oracle.mjs, nowhere else');
});
