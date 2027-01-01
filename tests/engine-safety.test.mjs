// Every engine run must be one that cannot open a window, make a sound, show a native dialog
// or leave anything behind. These tests run `runGodot` against a stand-in program, never the engine.

import assert from 'node:assert/strict';
import childProcess, { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, test } from 'node:test';
import { CLI, FIXTURES, LIB, lib } from './helpers.mjs';

const { SAFE_FLAGS, findGodotBinaries, isolatedEnv, resetEngineHealth, runGodot } = await lib('engine/oracle.mjs');
const { chooseBinary } = await lib('version.mjs');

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

function discover(t, { platform = 'linux', pathEntries = {}, engines }) {
  const savedEnv = process.env;
  const savedPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => {
    process.env = savedEnv;
    Object.defineProperty(process, 'platform', savedPlatform);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  process.env = { ...savedEnv };
  for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key];
  Object.defineProperty(process, 'platform', { value: platform });

  const lookup = platform === 'win32' ? 'where' : 'which';
  const lineEnding = platform === 'win32' ? '\r\n' : '\n';
  t.mock.method(fs, 'existsSync', (path) => Object.hasOwn(engines, path));
  t.mock.method(childProcess, 'spawnSync', (program, args) => {
    if (program === lookup) {
      const paths = args.flatMap((name) => pathEntries[name] ?? []);
      return {
        status: args.every((name) => pathEntries[name]?.length) ? 0 : 1,
        stdout: paths.map((path) => path + lineEnding).join(''),
      };
    }
    assert.ok(Object.hasOwn(engines, program), `unexpected program ${program}`);
    assert.deepEqual(args, ['--version']);
    return { status: 0, stdout: engines[program] + lineEnding };
  });
  syncBuiltinESMExports();
  return findGodotBinaries();
}

for (const name of ['godot', 'godot4']) {
  test(`discovers ${name} when it is the only one on PATH`, (t) => {
    const path = `/path with spaces/${name}`;
    const found = discover(t, {
      pathEntries: { [name]: [path] },
      engines: { [path]: '4.7.2.stable.official' },
    });
    assert.deepEqual(found.map((binary) => binary.path), [path]);
  });
}

test('discovers Windows paths from where output with CRLF line endings', (t) => {
  const godot = String.raw`C:\Program Files\Godot\godot.exe`;
  const godot4 = String.raw`C:\Tools\godot4.exe`;
  const found = discover(t, {
    platform: 'win32',
    pathEntries: { godot: [godot], godot4: [godot4] },
    engines: { [godot]: '4.7.2.stable.official', [godot4]: '4.8.rc1.official' },
  });
  assert.deepEqual(found.map((binary) => binary.path), [godot, godot4]);
});

test('finds the standard and version-labelled macOS bundles and matches the target', (t) => {
  const standard = '/Applications/Godot.app/Contents/MacOS/Godot';
  const labelled = '/Applications/Godot 4.8.app/Contents/MacOS/Godot';
  const found = discover(t, {
    platform: 'darwin',
    engines: { [standard]: '4.7.2.stable.official', [labelled]: '4.8.rc1.official' },
  });
  assert.deepEqual(found.map((binary) => binary.path), [standard, labelled]);
  const picked = chooseBinary(found, '4.8');
  assert.equal(picked.relation, 'same');
  assert.equal(picked.binary.path, labelled);
});

test('playtest setup failure exits 2 with stderr and no JSON at the CLI entry point', () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-playtest-'));
  dirs.push(dir);
  const project = join(dir, 'Game with spaces');
  cpSync(join(FIXTURES, 'playtest'), project, { recursive: true });
  const result = spawnSync(process.execPath, [CLI, 'playtest', project, '--json', '--binary', join(dir, 'missing-godot')], {
    encoding: 'utf8', timeout: 10_000,
    env: { ...process.env, UNSLOP_GODOT: '', GODOT_BIN: '', GODOT: '', GODOT4: '' },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^unslop-godot: No Godot 4 binary was found\..*missing-godot, is not a file.*\n$/);
});

// The tool itself is stopped while the engine runs, the way a person ends it with Ctrl-C or a closed
// terminal. The engine must go with it, and neither a copy of the project nor an override.cfg may stay.
// The stand-in hangs in the checking run, after it has written its pid and said whether its folder
// held an override.cfg (it does: `--strict` puts one into the copy). It ignores the polite signals,
// as an engine busy in a native call does, so only the kill that cannot be ignored ends it.
const treeOf = (root) => {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const abs = join(dir, name);
      if (statSync(abs).isDirectory()) walk(abs);
      else out.push(`${relative(root, abs)}:${createHash('sha1').update(readFileSync(abs)).digest('hex')}`);
    }
  };
  walk(root);
  return out;
};

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

const until = async (what, ms, ok) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.fail(`timed out waiting for ${what}`);
};

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  test(`a check stopped with ${signal} leaves no engine, no copy of the project and no override.cfg`, { skip: !posix }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'unslop-kill-'));
    dirs.push(root);
    const project = join(root, 'game');
    const scratch = join(root, 'tmp');
    const marks = join(root, 'marks');
    for (const d of [project, scratch, marks]) mkdirSync(d);
    writeFileSync(join(project, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="kill"\nconfig/features=PackedStringArray("4.2")\n');
    writeFileSync(join(project, 'a.gd'), 'extends Node\n');
    const { bin } = standIn(`trap '' TERM INT HUP
case "$*" in
  *--version*) echo "4.2.2.stable.official.abc123"; exit 0;;
  *--import*) exit 0;;
esac
[ -f override.cfg ] && echo yes > "${marks}/saw-override"
sleep 60 &
echo $! > "${marks}/grandchild.pid"
echo $$ > "${marks}/engine.pid"
wait`);
    const before = treeOf(project);
    const tool = spawn(process.execPath, [CLI, 'check', project, '--strict', '--binary', bin], {
      env: { ...process.env, TMPDIR: scratch, UNSLOP_NO_STATE: '1' },
      stdio: 'ignore',
    });
    const gone = new Promise((resolve) => tool.on('exit', (code, sig) => resolve({ code, sig })));
    let pids = [];
    try {
      await until('the engine to start', 30_000, () => existsSync(join(marks, 'engine.pid')) && existsSync(join(marks, 'grandchild.pid')));
      pids = ['engine', 'grandchild'].map((n) => Number(readFileSync(join(marks, `${n}.pid`), 'utf8')));
      assert.ok(existsSync(join(marks, 'saw-override')), 'the engine ran in a folder with an override.cfg, so this test can fail');
      tool.kill(signal);
      const ended = await Promise.race([gone, new Promise((r) => setTimeout(() => r(null), 10_000))]);
      assert.ok(ended, `the tool is still running ten seconds after ${signal}`);
      assert.equal(ended.sig, signal, 'the tool ends by the signal it was sent');
      await until('the engine and what it started to be gone', 5000, () => pids.every((p) => !alive(p)));
    } finally {
      if (tool.exitCode === null && tool.signalCode === null) tool.kill('SIGKILL');
      for (const p of pids) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
    }
    assert.deepEqual(readdirSync(scratch), [], 'no copy of the project and no temporary home is left in the temp folder');
    assert.deepEqual(treeOf(project), before, 'the project is byte for byte what it was, with no override.cfg');
    assert.equal(existsSync(join(project, 'override.cfg')), false);
  });
}

// A tool that ends by itself (an uncaught error, a process.exit in a command) while an engine runs
// is stopped as well, and the same things must be gone afterwards.
test('a check stopped with an exit while the engine runs leaves no engine and no temporary folder', { skip: !posix }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'unslop-exit-'));
  dirs.push(root);
  const scratch = join(root, 'tmp');
  const marks = join(root, 'marks');
  for (const d of [scratch, marks]) mkdirSync(d);
  const { bin } = standIn(`trap '' TERM INT HUP
sleep 60 &
echo $! > "${marks}/grandchild.pid"
echo $$ > "${marks}/engine.pid"
wait`);
  const tool = join(root, 'tool.mjs');
  writeFileSync(tool, `import { existsSync } from 'node:fs';
import { runGodot } from ${JSON.stringify(pathToFileURL(join(LIB, 'engine', 'oracle.mjs')).href)};
runGodot(${JSON.stringify(bin)}, ['--path', ${JSON.stringify(root)}], { timeoutMs: 120000 });
const timer = setInterval(() => {
  if (existsSync(${JSON.stringify(join(marks, 'grandchild.pid'))}) && existsSync(${JSON.stringify(join(marks, 'engine.pid'))})) { clearInterval(timer); process.exit(0); }
}, 25);
`);
  const run = spawn(process.execPath, [tool], { env: { ...process.env, TMPDIR: scratch }, stdio: 'ignore' });
  const gone = new Promise((resolve) => run.on('exit', (code, sig) => resolve({ code, sig })));
  let pids = [];
  try {
    const ended = await Promise.race([gone, new Promise((r) => setTimeout(() => r(null), 30_000))]);
    assert.ok(ended, 'the tool did not end by itself');
    assert.equal(ended.code, 0);
    pids = ['engine', 'grandchild'].map((n) => Number(readFileSync(join(marks, `${n}.pid`), 'utf8')));
    await until('the engine and what it started to be gone', 5000, () => pids.every((p) => !alive(p)));
  } finally {
    if (run.exitCode === null && run.signalCode === null) run.kill('SIGKILL');
    for (const p of pids) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
  }
  assert.deepEqual(readdirSync(scratch), [], 'the temporary home of the run is gone');
});

// One reaper serves every run. A listener added for each run would pile up on `process`, and Node
// warns about a possible leak at the eleventh.
test('a check stopped with a signal finds one reaper, however many engine runs came before', { skip: !posix }, async () => {
  const { bin } = standIn('exit 0');
  await runGodot(bin, []);
  const events = ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'];
  const counts = () => events.map((e) => process.listenerCount(e));
  const before = counts();
  for (let i = 0; i < 12; i++) await runGodot(bin, []);
  assert.deepEqual(counts(), before);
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
    'tests/verify.test.mjs', // starts node on the models in verify/, which use stand-ins and never an engine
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
