// What the engine runner promises about every run of the Godot binary, checked with stand-in engines that behave the ways a real one can.
//
//   node verify/engine.check.mjs [--json]
//
// The code under test is runGodot and askEngine in skills/unslop-godot/scripts/lib/engine/oracle.mjs. No real engine is started. Each
// case is a small shell script in the engine's place: it finishes, it fails, it hangs, it ignores the polite stop, it leaves a child
// behind, it crashes, it writes into its home, or it is the check of a project. The runner is asked to end it in time, to leave no
// process and no folder of it behind, to keep it out of the person's home folder and project, and to start nothing after a crash.
// The cases are played once, before the model is built, because a run of the engine is asynchronous and the checker is not. The
// model then picks each recorded case in turn, and the invariants judge what it left.
//
// The six kinds of property, and where each one is below.
//   state          { ran, outcome }: which case was played, and what the runner and the machine held afterwards.
//   transitions    play(name) judges one recorded case.
//   preconditions  a run after a crash is refused, and the engine is not started for it.
//   postconditions play(name) records the case it judged.
//   invariants     the invariants[] list below.
//   liveness       every run ends within its time limit, and every state that has not judged a case reaches one that has.

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { askEngine, isolatedEnv, resetEngineHealth, runGodot } from '../skills/unslop-godot/scripts/lib/engine/oracle.mjs';

const num = (value, fallback) => (value === undefined ? fallback : Number(value));
const MAX_STATES = num(process.env.MAX_STATES, 200000);
const MAX_DEPTH = num(process.env.MAX_DEPTH, Infinity);

// What every start of the engine begins with: no window, no sound, no XR runtime. Written out here, so a change to the list in the code is a change this model sees.
const EXPECTED_FLAGS = ['--headless', '--audio-driver', 'Dummy', '--xr-mode', 'off'];

// ---- The machine: a work folder, and a temp folder that is the runner's alone, so that anything it leaves behind can be seen. ----
const WORK = mkdtempSync(join(tmpdir(), 'unslop-verify-engine-'));
const REAL_HOME = homedir();
const PRIVATE = join(WORK, 'tmp');
mkdirSync(PRIVATE);
process.env.TMPDIR = PRIVATE;
// A shell reports the real path of its folder, and macOS keeps the temp folder behind a link, so a path is judged by either spelling.
const inPrivate = (path) => [PRIVATE, realpathSync(PRIVATE)].some((folder) => path.startsWith(folder + sep));
const stray = new Set();
process.on('exit', () => {
  for (const pid of stray) { try { process.kill(-pid, 'SIGKILL'); } catch { /* it is gone */ } }
  rmSync(WORK, { recursive: true, force: true });
});

const delay = (ms) => new Promise((done) => setTimeout(done, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);

// ---- The stand-in engine. Every start is logged to a folder of marks, and the last mark says the others are written; every script ends on its own within 12 seconds. ----
function writeEngine(name, marks, body) {
  const file = join(WORK, `${name}.sh`);
  writeFileSync(file, `#!/bin/sh
case "$*" in *--version*) echo "4.2.2.stable.official.abc123"; exit 0;; esac
echo "$*" >> "${marks}/args"
echo "$$" >> "${marks}/pids"
echo "$HOME" >> "${marks}/home"
echo "$CFFIXED_USER_HOME" >> "${marks}/cffixed"
pwd > "${marks}/cwd"
echo "$XDG_DATA_HOME $XDG_CONFIG_HOME $XDG_CACHE_HOME" >> "${marks}/xdg"
ls -A > "${marks}/listing"
[ -f override.cfg ] && cp override.cfg "${marks}/override"
echo ready >> "${marks}/ready"
if [ "$HOME" = "${REAL_HOME}" ]; then echo seen >> "${marks}/real-home"; exit 0; fi
${body}
`);
  chmodSync(file, 0o755);
  return file;
}

const DONE = 'echo "@@UNSLOP_DONE@@"';
const background = (marks, seconds) => `sleep ${seconds} & echo $! >> "${marks}/children"`;

// `budgetMs` is how long past the start a run may take when the runner does its job, before the slack for a busy machine is added.
const CASES = [
  { name: 'finishes', how: 'run', body: () => `${DONE}\nexit 0`, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, code: 0, starts: 1, printed: ['@@UNSLOP_DONE@@'] },
  { name: 'fails', how: 'run', body: () => `echo "SCRIPT ERROR: Parse Error: nope"\necho "an error on the other pipe" >&2\n${DONE}\nexit 1`, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, code: 1, starts: 1, printed: ['SCRIPT ERROR: Parse Error: nope', 'an error on the other pipe'] },
  { name: 'hangs', how: 'run', body: (m) => `${background(m, 12)}\nwait`, timeoutMs: 300, killGraceMs: 200, budgetMs: 1500, timedOut: true, crashed: false, starts: 1 },
  {
    name: 'ignores-the-polite-stop',
    how: 'run',
    body: (m) => `trap '' TERM\n${background(m, 12)}\ni=0\nwhile [ $i -lt 12 ]; do sleep 1; i=$((i+1)); done`,
    timeoutMs: 300,
    killGraceMs: 200,
    budgetMs: 1500,
    timedOut: true,
    crashed: false,
    starts: 1,
  },
  { name: 'leaves-a-child-behind', how: 'run', body: (m) => `${background(m, 12)}\n${DONE}\nexit 0`, timeoutMs: 20000, budgetMs: 1000, timedOut: false, crashed: false, code: 0, starts: 1 },
  { name: 'crashes', how: 'run', body: () => 'kill -KILL $$', timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: true, starts: 1, then: 'run-again' },
  { name: 'prints-a-crash-report', how: 'run', body: () => 'echo "handle_crash: Program crashed with signal 11"\nexit 1', timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: true, code: 1, starts: 1, then: 'run-again' },
  { name: 'prints-a-crash-handler-exception', how: 'run', body: () => 'echo "CrashHandlerException"\nexit 1', timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: true, code: 1, starts: 1, then: 'run-again' },
  { name: 'is-not-there', how: 'run', missing: true, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, code: -1, starts: 0, printed: ['ENOENT'] },
  {
    name: 'writes-into-its-home',
    how: 'run',
    body: () => `mkdir -p "$HOME/Library/Application Support/Godot" "$XDG_DATA_HOME/godot"\necho x > "$HOME/Library/Application Support/Godot/unslop-verify-marker"\necho x > "$XDG_DATA_HOME/godot/unslop-verify-marker"\n${DONE}`,
    timeoutMs: 20000,
    budgetMs: 0,
    timedOut: false,
    crashed: false,
    code: 0,
    starts: 1,
  },
  { name: 'checks-a-project', how: 'ask', body: () => DONE, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, starts: 2, override: true },
  { name: 'checks-a-project-that-has-its-own-override', how: 'ask', body: () => DONE, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, starts: 2, override: true, ownOverride: true },
  { name: 'checks-a-project-and-the-engine-hangs', how: 'ask', body: (m) => `${background(m, 12)}\nwait`, timeoutMs: 300, budgetMs: 2600, timedOut: true, crashed: false, starts: 2, override: true },
  { name: 'checks-a-project-and-the-import-hangs', how: 'ask', body: (m) => `case "$*" in *--import*) ${background(m, 12)}\nwait;; esac\n${DONE}`, timeoutMs: 300, budgetMs: 2600, timedOut: true, crashed: false, starts: 2, override: true },
  { name: 'checks-a-project-and-the-check-hangs', how: 'ask', body: (m) => `case "$*" in *--script*) ${background(m, 12)}\nwait;; esac\n${DONE}`, timeoutMs: 300, budgetMs: 2600, timedOut: true, crashed: false, starts: 2, override: true },
  { name: 'checks-a-project-and-the-import-crashes', how: 'ask', body: () => `case "$*" in *--import*) kill -KILL $$;; esac\n${DONE}`, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: true, refused: true, starts: 1, override: true, args: 1 },
  { name: 'checks-a-project-with-no-override', how: 'ask', body: () => DONE, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, starts: 2, override: false },
  { name: 'checks-a-project-and-keeps-the-copy', how: 'ask', body: () => DONE, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, starts: 2, override: true, askOptions: { keep: true }, keeps: true },
  { name: 'checks-a-project-with-warnings', how: 'ask', body: () => DONE, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, starts: 2, override: true, askOptions: { warnings: true }, second: '--path COPY --debug --ignore-error-breaks --script CHECKER -- MANIFEST' },
  { name: 'checks-a-project-deeply', how: 'ask', body: () => DONE, timeoutMs: 20000, budgetMs: 0, timedOut: false, crashed: false, starts: 2, override: true, askOptions: { deep: true }, second: '--path COPY --script CHECKER -- MANIFEST --deep' },
];

// ---- Reading what a case left. ----
function treeOf(root) {
  const out = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const abs = join(dir, name);
      if (statSync(abs).isDirectory()) walk(abs);
      else out[relative(root, abs).split(sep).join('/')] = readFileSync(abs).toString('base64');
    }
  };
  walk(root);
  return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// What a start was asked, after the safe flags, with the folders of the check named: the copy, the checker script and the list of files.
const shapeOf = (line) => line.slice(EXPECTED_FLAGS.join(' ').length + 1).split(' ').map((word, i, all) => ({ '--path': 'COPY', '--script': 'CHECKER', '--': 'MANIFEST' }[all[i - 1]] ?? word)).join(' ');
const IMPORT = '--path COPY --import';
const CHECK = '--path COPY --script CHECKER -- MANIFEST';
const changedBetween = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((rel) => a[rel] !== b[rel]).sort();
const ENTRIES = [{ key: 'debug/gdscript/warnings/unsafe_property_access', level: 'warn' }];

// A busy machine slows every run. One run of a stand-in that finishes says by how much, and the slack allowed is eight times that, between 2.5 and 8 seconds.
// It is the first run of this process, with no reset before it, so it also says whether a fresh process may start the engine.
let FRESH = null;
async function calibrate() {
  const marks = join(WORK, 'calibrate-marks');
  mkdirSync(marks);
  const engine = writeEngine('calibrate', marks, `${DONE}\nexit 0`);
  const started = Date.now();
  FRESH = await runGodot(engine, ['--path', WORK, '--script', 'x.gd'], { cwd: WORK, timeoutMs: 30000 });
  for (const name of readdirSync(PRIVATE)) rmSync(join(PRIVATE, name), { recursive: true, force: true });
  return Math.min(8000, Math.max(2500, 8 * (Date.now() - started)));
}
const SLACK = await calibrate();

async function playOnce(kase, attempt, timeoutMs) {
  resetEngineHealth();
  const tag = `${kase.name}-${attempt}`;
  const marks = join(WORK, `${tag}-marks`);
  mkdirSync(marks);
  const engine = kase.missing ? join(WORK, 'there-is-no-engine-here') : writeEngine(tag, marks, kase.body(marks));
  const project = join(WORK, `${tag}-project`);
  mkdirSync(project);
  writeFileSync(join(project, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="verify"\n');
  writeFileSync(join(project, 'a.gd'), 'extends Node\n');
  mkdirSync(join(project, 'scripts'));
  writeFileSync(join(project, 'scripts', 'b.gd'), 'extends Node\n');
  for (const cache of ['.git', '.godot', '.import', '.mono', 'node_modules']) {
    mkdirSync(join(project, cache));
    writeFileSync(join(project, cache, 'cache.txt'), 'x\n');
  }
  if (kase.ownOverride) writeFileSync(join(project, 'override.cfg'), '[application]\nconfig/name="mine"\n');
  const before = treeOf(project);
  const outcome = { name: kase.name, how: kase.how, limitMs: kase.budgetMs + SLACK + 2 * (timeoutMs - kase.timeoutMs), attempt, ended: false, tookMs: null, result: null, second: null };
  const started = Date.now();
  const call = kase.how === 'ask'
    ? askEngine(project, ['a.gd'], { godot: engine, timeoutMs, override: kase.override ? ENTRIES : null, ...(kase.askOptions ?? {}) })
    : runGodot(engine, ['--path', project, '--script', 'x.gd'], { cwd: project, timeoutMs, killGraceMs: kase.killGraceMs });
  const result = await Promise.race([call, new Promise((done) => { setTimeout(() => done(null), 40000).unref(); })]);
  outcome.tookMs = Date.now() - started;
  outcome.ended = result !== null;
  if (result) outcome.result = { timedOut: result.timedOut, crashed: result.crashed, refused: result.refused ?? false, code: result.code ?? null, signal: result.signal ?? null, ms: result.ms ?? null };
  outcome.kept = Boolean(result?.sandbox) && existsSync(join(String(result?.sandbox), 'project.godot'));
  outcome.printed = result ? (kase.printed ?? []).map((text) => String(result.out).includes(text)) : [];
  if (result && kase.then === 'run-again') {
    const again = await runGodot(engine, ['--path', project, '--script', 'x.gd'], { cwd: project, timeoutMs });
    outcome.second = { refused: again.refused, crashed: again.crashed, timedOut: again.timedOut, code: again.code, said: String(again.out) };
  }
  // What the stand-in engine saw, and what is left of it.
  const pids = [...lines(join(marks, 'pids')), ...lines(join(marks, 'children'))].map(Number).filter(Number.isInteger);
  for (const pid of pids) stray.add(pid);
  const until = Date.now() + 5000;
  while (Date.now() < until && pids.some(alive)) await delay(50);
  const homes = lines(join(marks, 'home'));
  const cffixed = lines(join(marks, 'cffixed'));
  outcome.starts = lines(join(marks, 'pids')).length;
  outcome.began = lines(join(marks, 'ready')).length;
  outcome.argsFirst = lines(join(marks, 'args')).map((line) => line.startsWith(`${EXPECTED_FLAGS.join(' ')} `));
  outcome.shapes = lines(join(marks, 'args')).map(shapeOf);
  outcome.home = {
    isolated: homes.length > 0 && homes.every((home, i) => inPrivate(home) && home !== REAL_HOME && cffixed[i] === home),
    removed: homes.length > 0 && homes.every((home) => !existsSync(home)),
    named: homes.every((home) => basename(home).startsWith('unslop-home-')),
    sawRealHome: existsSync(join(marks, 'real-home')),
  };
  const folders = lines(join(marks, 'xdg')).map((line) => line.split(' '));
  outcome.foldersInHome = folders.length === homes.length && folders.every((three, i) => three.length === 3 && three.every((folder) => folder.startsWith(`${homes[i]}${sep}`)));
  outcome.running = pids.filter(alive).map(String);
  outcome.left = readdirSync(PRIVATE).sort();
  const after = treeOf(project);
  outcome.project = { changed: changedBetween(before, after), overrideLeft: Boolean(after['override.cfg']) && !before['override.cfg'] };
  const copyOverride = existsSync(join(marks, 'override')) ? readFileSync(join(marks, 'override'), 'utf8') : null;
  const cwd = lines(join(marks, 'cwd')).at(-1) ?? '';
  const pathArg = /--path (\S+)/.exec(lines(join(marks, 'args')).at(-1) ?? '')?.[1] ?? '';
  outcome.copy = {
    overrideAbsent: copyOverride === null,
    sawOverride: copyOverride !== null && copyOverride.includes('unsafe_property_access') && (!kase.ownOverride || copyOverride.includes('config/name="mine"')),
    cwdInCopy: inPrivate(cwd),
    pathArgInCopy: inPrivate(pathArg),
    listing: lines(join(marks, 'listing')).sort(),
    named: basename(cwd) === 'project' && basename(dirname(cwd)).startsWith('unslop-godot-'),
  };
  for (const name of outcome.left) rmSync(join(PRIVATE, name), { recursive: true, force: true });
  for (const pid of pids) { try { process.kill(-pid, 'SIGKILL'); } catch { /* it is gone */ } }
  return outcome;
}

// A hang is judged on a run in which the stand-in began. On a busy machine the runner can stop a stand-in with a short timeout before it has
// written its marks, and such a run shows nothing about the runner. A case whose stand-in did not get through its preamble is played again with
// twice the timeout, up to four plays, and is judged on the last. A runner that never lets a stand-in begin fails all four and is reported.
async function play(kase) {
  const plays = kase.timeoutMs < 20000 ? 4 : 1;
  let outcome;
  for (let attempt = 0; attempt < plays; attempt++) {
    outcome = await playOnce(kase, attempt, kase.timeoutMs * 2 ** attempt);
    if (outcome.began >= kase.starts) break;
  }
  return outcome;
}

const OUTCOMES = new Map();
for (const kase of CASES) OUTCOMES.set(kase.name, await play(kase));
const byName = (name) => CASES.find((c) => c.name === name);

// What the folder of a check holds: the project's own files and the override the check adds, and none of the caches the project keeps.
const COPY_HOLDS = ['a.gd', 'override.cfg', 'project.godot', 'scripts'];

// The environment that gives a run its home, asked for each platform: every variable that says where a program keeps its files is in the home.
function environmentFault() {
  const home = join(sep, 'run', 'home');
  for (const platform of ['darwin', 'linux', 'win32']) {
    const env = isolatedEnv(home, platform);
    for (const name of ['HOME', 'CFFIXED_USER_HOME']) if (env[name] !== home) return `${platform}: ${name} is ${env[name]}, and it must be the home of the run`;
    for (const name of ['XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME']) if (!String(env[name]).startsWith(`${home}${sep}`)) return `${platform}: ${name} is ${env[name]}, outside the home of the run`;
    for (const [name, value] of Object.entries(env)) if (!String(value).startsWith(home)) return `${platform}: ${name} is ${value}, outside the home of the run`;
    const windows = ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA'];
    if (platform === 'win32') {
      if (env.USERPROFILE !== home) return `win32: USERPROFILE is ${env.USERPROFILE}, and it must be the home of the run`;
      if (!windows.every((name) => String(env[name]).startsWith(`${home}`))) return 'win32: APPDATA or LOCALAPPDATA is outside the home of the run';
      if (env.APPDATA === env.LOCALAPPDATA) return 'win32: APPDATA and LOCALAPPDATA are the same folder';
    } else if (windows.some((name) => name in env)) {
      return `${platform}: the environment names a Windows folder`;
    }
  }
  return null;
}

// ---- The model. ----
const model = {
  name: `the engine runner, ${CASES.length} stand-in engines`,
  assumptions: [
    `${CASES.length} cases, each a shell script in the engine's place: one that finishes, one that fails, one that hangs, one that ignores the polite stop, one that leaves a child behind, one that crashes, one that writes into its home, and three that stand in for the check of a project (one that finishes, one in a project that has its own override.cfg, one that hangs)`,
    'the operating system delivers a kill to a process group. Nothing in the tool can stop a kill of the tool itself, so a test stops it with SIGTERM, SIGINT and SIGHUP instead (tests/engine-safety.test.mjs)',
    'a stand-in ends on its own within 12 seconds, so a runner that fails to stop it cannot leave it running for good. The model ends any that is left once it has looked',
    'a busy machine slows a run by less than the slack measured from one run of a stand-in that finishes (8 times that run, between 2.5 and 8 seconds), and a process that has been killed is gone within 5 seconds',
    'a stand-in that the runner stopped before it had written its marks is played again with twice the timeout, up to four plays, because a hang can only be judged on a run that began',
    'the real engine is not started here. What it prints and whether the project loads is asked in the engine-agree run, and the runner is asked here only about its own behaviour',
  ],
  refuses: 'throw',
  init: () => ({ ran: null, outcome: null }),
  terminal: (s) => s.outcome !== null,
  actions: [
    {
      name: 'play',
      params: () => CASES.map((c) => c.name),
      pre: (s, name) => s.outcome === null && CASES.some((c) => c.name === name),
      refuses: false,
      pinned: 'the cases are judged one by one, and the invariants judge everything each case left on the machine',
      apply: (s, name) => ({ ran: name, outcome: OUTCOMES.get(name) }),
      post: [
        (before, after, name) => (after.ran === name && after.outcome.name === name) || 'play must say which case it judged',
      ],
    },
  ],
  invariants: [
    {
      name: 'every-run-ends-in-time',
      holds: (s) => !s.outcome || (s.outcome.ended && s.outcome.tookMs <= s.outcome.limitMs) || `${s.outcome.name}: the run ${s.outcome.ended ? `took ${s.outcome.tookMs} ms and the limit is ${s.outcome.limitMs} ms` : 'never ended'}`,
    },
    {
      name: 'no-process-is-left-running',
      holds: (s) => !s.outcome || s.outcome.running.length === 0 || `${s.outcome.name}: ${s.outcome.running.length} process(es) of the engine were still running 5 seconds after the run ended`,
    },
    {
      name: 'a-timeout-is-told-from-the-end-of-a-run',
      holds: (s) => !s.outcome || !s.outcome.result || s.outcome.result.timedOut === byName(s.ran).timedOut || `${s.outcome.name}: timedOut is ${s.outcome.result.timedOut} and it must be ${byName(s.ran).timedOut}`,
    },
    {
      name: 'a-crash-is-told-from-a-failure',
      holds: (s) => {
        if (!s.outcome || !s.outcome.result) return true;
        const kase = byName(s.ran);
        if (s.outcome.result.refused !== (kase.refused ?? false)) return `${s.outcome.name}: refused is ${s.outcome.result.refused} and it must be ${kase.refused ?? false}`;
        if (s.outcome.result.crashed !== kase.crashed) return `${s.outcome.name}: crashed is ${s.outcome.result.crashed} and it must be ${kase.crashed}`;
        if (kase.code !== undefined && s.outcome.result.code !== kase.code) return `${s.outcome.name}: the exit code is ${s.outcome.result.code} and it must be ${kase.code}`;
        return true;
      },
    },
    {
      name: 'a-crash-ends-engine-use',
      holds: (s) => {
        if (!s.outcome || byName(s.ran).then !== 'run-again') return true;
        if (!s.outcome.second || s.outcome.second.refused !== true) return `${s.outcome.name}: a run after a crash was started, and it must be refused`;
        const { second } = s.outcome;
        if (second.crashed || second.timedOut || second.code !== -1 || !/crashed earlier/.test(second.said)) return `${s.outcome.name}: a refused run must say it did not run: crashed ${second.crashed}, timedOut ${second.timedOut}, code ${second.code}, "${second.said}"`;
        return s.outcome.starts === 1 || `${s.outcome.name}: the engine was started ${s.outcome.starts} times, and a run after a crash must not start it`;
      },
    },
    {
      name: 'every-start-has-the-safe-flags-first',
      holds: (s) => {
        if (!s.outcome) return true;
        const kase = byName(s.ran);
        if (s.outcome.starts !== kase.starts) return `${s.outcome.name}: the engine was started ${s.outcome.starts} times, and the case starts it ${kase.starts}`;
        return (s.outcome.argsFirst.length === kase.starts && s.outcome.argsFirst.every(Boolean)) || `${s.outcome.name}: a start did not begin with ${EXPECTED_FLAGS.join(' ')}`;
      },
    },
    {
      name: 'a-run-has-a-home-of-its-own-and-it-is-removed',
      holds: (s) => {
        if (!s.outcome || byName(s.ran).starts === 0) return true;
        const { home } = s.outcome;
        if (home.sawRealHome) return `${s.outcome.name}: the engine ran with the person's own home folder`;
        if (!home.named) return `${s.outcome.name}: the home of the run is not named unslop-home-..., so a person cannot tell what to clean up`;
        if (!home.isolated) return `${s.outcome.name}: the engine's home is not a folder of the runner's own, with the same folder for CFFIXED_USER_HOME`;
        return home.removed || `${s.outcome.name}: the home of the run was left behind`;
      },
    },
    {
      name: 'nothing-is-left-in-the-temp-folder',
      holds: (s) => {
        if (!s.outcome) return true;
        if (byName(s.ran).keeps) return (s.outcome.kept && s.outcome.left.length === 1 && s.outcome.left[0].startsWith('unslop-godot-')) || `${s.outcome.name}: a copy that was asked for must be kept and be the only thing left, and the temp folder holds ${JSON.stringify(s.outcome.left)}`;
        return s.outcome.left.length === 0 || `${s.outcome.name}: ${s.outcome.left.join(', ')} was left in the temp folder`;
      },
    },
    {
      name: 'the-project-is-never-touched',
      holds: (s) => !s.outcome || (s.outcome.project.changed.length === 0 && !s.outcome.project.overrideLeft) || `${s.outcome.name}: the project changed in ${s.outcome.project.changed.join(', ') || 'nothing'}${s.outcome.project.overrideLeft ? ' and an override.cfg was left in it' : ''}`,
    },
    {
      name: 'the-check-runs-on-a-copy-that-has-the-override',
      holds: (s) => {
        if (!s.outcome || s.outcome.how !== 'ask') return true;
        const { copy } = s.outcome;
        const kase = byName(s.ran);
        if (kase.override && !copy.sawOverride) return `${s.outcome.name}: the engine did not find the override in its folder, or the project's own override was lost`;
        if (!kase.override && !copy.overrideAbsent) return `${s.outcome.name}: the copy has an override.cfg, and no override was asked for`;
        if (!copy.named) return `${s.outcome.name}: the copy is not <unslop-godot-...>/project, so a person cannot tell what to clean up`;
        return (copy.cwdInCopy && copy.pathArgInCopy) || `${s.outcome.name}: the engine was not run in a copy of the project`;
      },
    },
    {
      name: 'a-check-asks-the-engine-to-import-and-then-to-run-the-checker',
      holds: (s) => {
        if (!s.outcome || s.outcome.how !== 'ask') return true;
        const kase = byName(s.ran);
        const want = [IMPORT, kase.second ?? CHECK].slice(0, kase.args ?? 2);
        return same(s.outcome.shapes, want) || `${s.outcome.name}: the engine was asked ${JSON.stringify(s.outcome.shapes)}, and it must be asked ${JSON.stringify(want)}`;
      },
    },
    {
      name: 'a-check-says-how-long-it-took',
      holds: (s) => {
        if (!s.outcome || s.outcome.how !== 'ask' || !s.outcome.result) return true;
        const { ms } = s.outcome.result;
        return (Number.isFinite(ms) && ms >= 0 && ms <= s.outcome.tookMs) || `${s.outcome.name}: the check says it took ${ms} ms, and the run took ${s.outcome.tookMs} ms`;
      },
    },
    {
      name: 'a-fresh-process-may-start-the-engine',
      holds: () => (FRESH && FRESH.refused === false && FRESH.code === 0) || `the first run of a new process was ${FRESH?.refused ? 'refused' : 'not a clean run'}`,
    },
    {
      name: 'a-run-keeps-the-engines-folders-in-its-home',
      holds: (s) => !s.outcome || s.outcome.foldersInHome || `${s.outcome.name}: the data, config or cache folder of the engine is not inside the home of its run`,
    },
    {
      name: 'the-runner-hands-back-what-the-engine-printed',
      holds: (s) => {
        if (!s.outcome) return true;
        const missing = (byName(s.ran).printed ?? []).filter((_, i) => !s.outcome.printed[i]);
        return missing.length === 0 || `${s.outcome.name}: the output of the run does not hold ${JSON.stringify(missing)}`;
      },
    },
    {
      name: 'the-copy-holds-the-project-and-none-of-its-caches',
      holds: (s) => {
        if (!s.outcome || s.outcome.how !== 'ask') return true;
        const want = byName(s.ran).override ? COPY_HOLDS : COPY_HOLDS.filter((name) => name !== 'override.cfg');
        return same(s.outcome.copy.listing, want) || `${s.outcome.name}: the copy the engine ran in holds ${JSON.stringify(s.outcome.copy.listing)}, and it must hold ${JSON.stringify(want)}`;
      },
    },
    {
      name: 'the-environment-of-a-run-keeps-every-folder-in-its-home',
      holds: () => environmentFault() ?? true,
    },
  ],
  liveness: [
    { name: 'every-case-is-judged', from: (s) => s.outcome === null, to: (s) => s.outcome !== null },
  ],
};

// ---- ENGINE. No need to edit below this line. ----
// The version of this engine. A project that copied an older one keeps working, and meets the newer checks when it copies this one again.
// To upgrade, replace everything below the ENGINE line and keep the implementation and the model. Nothing here needs a line above it
// except MAX_STATES and MAX_DEPTH, which every engine has read from there.
const ENGINE_VERSION = 2;
// A limit is a whole number, or the run is refused with the name of the limit and what was given. A typo must not switch a bound off, and a
// 0 must not quietly become another number. Infinity is the one way to say that there is no limit.
const settingProblems = [];
const setting = (name, fallback, least, whole = true) => {
  const text = process.env[name];
  if (text === undefined) return fallback;
  const value = Number(text);
  if (text.trim() !== '' && (whole ? Number.isInteger(value) : Number.isFinite(value)) && value >= least) return value;
  settingProblems.push(`${name} is ${whole ? 'a whole number' : 'a number'} from ${least}, and it is ${JSON.stringify(text)}`);
  return fallback;
};
for (const [name, value, least] of [['MAX_STATES', MAX_STATES, 1], ['MAX_DEPTH', MAX_DEPTH, 0]]) {
  if (process.env[name] !== undefined && value !== Infinity && !(Number.isInteger(value) && value >= least)) settingProblems.push(`${name} is a whole number from ${least}, and it is ${JSON.stringify(process.env[name])}`);
}
const MAX_PINS = setting('MAX_PINS', 2000, 1); // how many transitions of one step the pinned check asks about
const MAX_OFF_MODEL = setting('MAX_OFF_MODEL', 2000, 1); // how many states are followed after the code accepts a step the model forbids
const PROGRESS_SECONDS = setting('PROGRESS_SECONDS', 15, 0, false); // 0 is off
if (settingProblems.length) {
  console.error(`The settings cannot be read.\n${settingProblems.map((problem) => `  ${problem}`).join('\n')}`);
  process.exit(2);
}
const startedAt = Date.now();
let lastSaid = startedAt;
// A long run says that it is alive, on stderr so the answer on stdout stays clean. The explorer is one synchronous loop, so it asks the clock itself.
function progress(what) {
  if (!PROGRESS_SECONDS) return;
  const now = Date.now();
  if (now - lastSaid < PROGRESS_SECONDS * 1000) return;
  lastSaid = now;
  process.stderr.write(`still going after ${Math.round((now - startedAt) / 1000)} s: ${what()}\n`);
}
// A model that cannot be run is refused with a sentence and exit 2, before anything is said about it.
const cannotRead = (what) => { console.error(`The model cannot be read.\n  ${what}`); process.exit(2); };
const why = (error) => (error instanceof Error ? error.message : String(error));
const canon = (value) => {
  try {
    return JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]]))
      : item));
  } catch (error) {
    return cannotRead(`a state or a value is not plain JSON data, and states are compared as text: ${why(error)}`);
  }
};
const say = (value) => { const text = JSON.stringify(value) ?? String(value); return text.length > 150 ? `${text.slice(0, 147)}...` : text; };
const labelOf = (action, param) => (param === undefined ? action.name : `${action.name}(${JSON.stringify(param)})`);
const english = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const verdict = (value) => (value === true || value === undefined ? null : typeof value === 'string' ? value : 'it is false');
// The model's own functions can throw. In a check of a state the run reached, a throw is that check failing, as a sentence with the step that led there.
// In the definition of the model (init, params, pre, terminal, a liveness test) it is a model that cannot be read, and nothing is said about it.
const thrown = (error) => `it threw: ${why(error)}`;
// A postcondition is one function or a list of clauses. The first clause that does not hold is the answer, as its sentence.
const firstBad = (post, ...args) => {
  for (const clause of [post ?? []].flat()) {
    let bad;
    try { bad = verdict(clause(...args)); } catch (error) { bad = thrown(error); }
    if (bad) return bad;
  }
  return null;
};
const invariantBad = (invariant, state) => { try { return verdict(invariant.holds(state)); } catch (error) { return thrown(error); } };
const reasoned = (value) => typeof value === 'string' && value.trim().length >= 12;

// A model that cannot be read is refused before anything is explored. An opt-out is a sentence with a reason, never a bare false.
const REFUSALS = ['either', 'throw', 'unchanged'];
const refusalOf = (action) => { const style = action.refuses ?? model.refuses ?? 'either'; return style === true ? 'either' : style; };
const problems = [];
if (model.refuses !== undefined && !REFUSALS.includes(model.refuses)) problems.push(`refuses on the model is 'throw', 'unchanged' or 'either', and it is ${say(model.refuses)}`);
if (model.pinned !== undefined && !reasoned(model.pinned)) problems.push('pinned on the model takes a sentence that says why the changed fields are not asked about. Leave it out to keep the check on');
for (const action of model.actions) {
  const at = `the step ${action.name}: `;
  if (![undefined, true, false, ...REFUSALS].includes(action.refuses)) problems.push(`${at}refuses is 'throw', 'unchanged', 'either' or false, and it is ${say(action.refuses)}`);
  if (action.leavesOut !== undefined && !reasoned(action.leavesOut)) problems.push(`${at}leavesOut takes a sentence that says why the values are left out. Leave it out to keep the check on`);
  if (action.pinned !== undefined && !reasoned(action.pinned)) problems.push(`${at}pinned takes a sentence that says why the changed fields are not asked about. Leave it out to keep the check on`);
  if (action.free !== undefined && (!action.free || typeof action.free !== 'object' || Array.isArray(action.free) || !Object.values(action.free).every(reasoned))) problems.push(`${at}free is { field: 'why' }, a sentence for each field`);
}
if (problems.length) {
  console.error(`The model cannot be read.\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
  process.exit(2);
}

const keys = [];
const states = [];
const depths = [];
const out = [];
const parent = [];
const off = []; // true for a state that exists only because the code accepted a step the model forbids, or that came from one
const seen = new Map();
let truncated = false;
const stoppedBy = new Set(); // which limit ended the search: states, depth or off-model
let offCount = 0;
let transitions = 0;

const results = new Map(); // check name -> { ok, detail, trace, count }
const register = (name) => { if (!results.has(name)) results.set(name, { ok: true, more: 0, count: 0 }); return results.get(name); };
// The steps to a failure are built only for the first one, because a long run of failures must not cost a path each.
function fail(name, message, at, extra) {
  const entry = register(name);
  if (!entry.ok) { entry.more += 1; return; }
  entry.ok = false;
  entry.message = message;
  entry.labels = at === null ? [] : [...pathTo(at), ...(extra ? [extra] : [])];
  entry.at = at;
}
const pathTo = (index) => { const labels = []; for (let at = index; parent[at]; at = parent[at][0]) labels.unshift(parent[at][1]); return labels; };

function discover(state, from, label) {
  const key = canon(state);
  const known = seen.get(key);
  if (known !== undefined) return known;
  // A guard that is missing can let the code open an endless set of states, such as a payment that may be negative. The ones that come from a
  // step the model forbids are followed so the invariants judge them, up to MAX_OFF_MODEL, and the search says it was cut there.
  const outside = (typeof label === 'string' && label.startsWith('!')) || (from !== null && off[from]);
  if (outside && offCount >= MAX_OFF_MODEL) { truncated = true; stoppedBy.add('off-model'); return -1; }
  if (states.length >= MAX_STATES) { truncated = true; stoppedBy.add('states'); return -1; }
  const index = states.length;
  seen.set(key, index);
  keys.push(key);
  states.push(state);
  depths.push(from === null ? 0 : depths[from] + 1);
  out.push([]);
  off.push(outside);
  if (outside) offCount += 1;
  parent.push(from === null ? null : [from, label]);
  return index;
}

let initial;
try { initial = model.init(); } catch (error) { cannotRead(`init threw: ${why(error)}`); }
const startStates = Array.isArray(initial) ? initial : [initial];
for (const state of startStates) discover(state, null, null);
// The pinned check asks about fields, so it needs states that have them.
const fielded = startStates.every((state) => Boolean(state) && typeof state === 'object' && !Array.isArray(state));
// A step that hands back nothing, or a thing that is not a state, has not made a state. It is reported, and no state is followed from it.
const isState = (value) => value !== undefined && (!fielded || (value !== null && typeof value === 'object' && !Array.isArray(value)));
for (const invariant of model.invariants ?? []) register('inv:' + invariant.name);
for (const action of model.actions) {
  register('guard:' + action.name);
  register('post:' + action.name);
  if (fielded) register('pinned:' + action.name);
  if (action.params) register('values:' + action.name);
}
register('pure');
register('deadlock');
register('coverage');
const fired = new Set();
const terminal = model.terminal ?? (() => false);
const stops = (state) => { try { return Boolean(terminal(state)); } catch (error) { return cannotRead(`terminal threw on ${say(state)}: ${why(error)}`); } };

// Two notebooks the loop fills for the checks that run after it. tried: which values each step was run with, whether pre accepted them, and whether
// they were refused where the step could run (live: pre said yes to some value of the list in that state). A value refused in a state where pre refuses
// every value was refused because of the state, and says nothing about the value. kept: some of the transitions each step made, the state before it,
// the value and the state after it.
const tried = new Map();
const kept = new Map();
const noteTried = (action, param, allowed, live) => {
  const book = tried.get(action.name) ?? new Map();
  tried.set(action.name, book);
  const key = canon(param);
  const row = book.get(key) ?? { value: param, allowed: false, refused: false, live: false };
  if (allowed) row.allowed = true; else if (live) row.refused = true;
  if (live) row.live = true;
  book.set(key, row);
};
const keep = (action, at, param, next) => {
  if (!fielded) return;
  const book = kept.get(action.name) ?? { total: 0, list: [] };
  kept.set(action.name, book);
  book.total += 1;
  if (book.list.length < MAX_PINS) book.list.push({ at, param, next });
};

for (let i = 0; i < states.length; i += 1) {
  let state = states[i];
  if ((i & 15) === 0) progress(() => 'visited ' + i + ' of the ' + states.length + ' states found so far, ' + transitions + ' transitions');
  for (const invariant of model.invariants ?? []) {
    const entry = register('inv:' + invariant.name);
    entry.count += 1;
    const bad = invariantBad(invariant, state);
    if (bad) fail('inv:' + invariant.name, bad, i);
  }
  if (depths[i] >= MAX_DEPTH) { truncated = true; stoppedBy.add('depth'); continue; }
  let enabledCount = 0;
  for (const action of model.actions) {
    const guard = register('guard:' + action.name);
    let list = [undefined];
    if (action.params) {
      try { list = action.params(state); } catch (error) { cannotRead(`the step ${action.name}: params threw on ${say(state)}: ${why(error)}`); }
      if (!Array.isArray(list)) cannotRead(`the step ${action.name}: params returns a list of values, and it returned ${say(list)} on ${say(state)}`);
    }
    // pre answers for every value of the list before any of them is run. The step can run in this state when pre says yes to some value (live),
    // and only then does a refusal of another value say something about that value.
    const answers = list.map((param) => {
      try { return Boolean(action.pre(state, param)); } catch (error) { return cannotRead(`the step ${action.name}: pre threw on ${say(state)}${param === undefined ? '' : ` with ${say(param)}`}: ${why(error)}`); }
    });
    const live = answers.some(Boolean);
    for (const [at, param] of list.entries()) {
      const label = labelOf(action, param);
      const allowed = answers[at];
      // values and pinned ask about the model's own states. A state that exists only because the code accepted a forbidden step would give
      // them values and transitions the model never meant.
      if (action.params && !off[i]) noteTried(action, param, allowed, live);
      if (allowed) {
        enabledCount += 1;
        let next;
        try {
          next = action.apply(state, param);
        } catch (error) {
          fail('guard:' + action.name, 'the model allows ' + label + ' but the implementation refused it: ' + why(error), i, label);
          continue;
        }
        fired.add(action.name);
        if (!isState(next)) {
          fail('post:' + action.name, label + ' returned ' + say(next) + ', and that is not a state' + (fielded ? ' (an object with fields)' : ''), i, label);
          continue;
        }
        guard.count += 1;
        if (canon(state) !== keys[i]) {
          fail('pure', label + ' changed the state it was given. Return a new state and leave the old one alone', i, label);
          states[i] = JSON.parse(keys[i]);
          state = states[i];
        }
        const post = register('post:' + action.name);
        post.count += 1;
        const bad = firstBad(action.post, state, next, param);
        if (bad) fail('post:' + action.name, bad, i, label);
        const target = discover(next, i, label);
        transitions += 1;
        if (target !== -1) out[i].push([label, target]);
        if (!off[i]) keep(action, i, param, next);
      } else if (action.refuses !== false) {
        // How the model wants a refusal to look: an error, the state back as it was, or either one.
        const style = refusalOf(action);
        let applied = null;
        let raised = false;
        try {
          applied = action.apply(state, param);
        } catch {
          raised = true;
        }
        if (canon(state) !== keys[i]) {
          fail('pure', label + ' changed the state it was given although the model refuses it. Return a new state and leave the old one alone', i, label);
          states[i] = JSON.parse(keys[i]);
          state = states[i];
        }
        if (raised) {
          if (style === 'unchanged') fail('guard:' + action.name, 'the model forbids ' + label + ' and expects the state back as it was, but the implementation raised an error', i, label);
          else guard.count += 1;
          continue;
        }
        if (!isState(applied)) {
          fail('guard:' + action.name, 'the model forbids ' + label + ' but the implementation returned ' + say(applied) + ' instead of refusing it, and that is not a state', i, label);
          continue;
        }
        if (canon(applied) === keys[i]) {
          if (style === 'throw') fail('guard:' + action.name, 'the model forbids ' + label + ' and expects an error, but the implementation returned the state unchanged', i, label);
          else guard.count += 1;
        } else {
          fail('guard:' + action.name, 'the model forbids ' + label + ' but the implementation accepted it and changed the state to ' + say(applied), i, label);
          // What the code really does is reachable too, so the invariants judge it. A step the code accepts and the spec forbids is marked with a !.
          const target = discover(applied, i, '!' + label);
          transitions += 1;
          if (target !== -1) out[i].push(['!' + label, target]);
        }
      }
    }
  }
  if (enabledCount === 0 && !stops(state)) fail('deadlock', 'no step is possible and the model does not call this a stopping point', i);
}

const exhaustive = !truncated;
const never = model.actions.filter((action) => !fired.has(action.name) && action.optional !== true).map((action) => action.name);
if (never.length && exhaustive) fail('coverage', 'these steps were never possible in any reachable state: ' + never.join(', ') + '. Check the model, or mark one optional', null);

// values:<step>. A guard is only checked against a value somebody tried, so the list of values is itself checked. A step that is only
// ever tried with 1 to 3 cannot tell a deleted guard from a kept one. Zero, a negative, a fraction and a value past each limit are asked for.
function checkValues(action) {
  const entry = register('values:' + action.name);
  const rows = [...(tried.get(action.name)?.values() ?? [])];
  if (rows.length === 0) { entry.note = 'no value was tried'; return; }
  const shown = say(rows.map((row) => row.value));
  if (action.leavesOut !== undefined) { entry.note = 'tried ' + shown + '. Some kinds of value are left out on purpose: ' + action.leavesOut; return; }
  // A value counts where the step can run. In a state where pre refuses every value the refusal comes from the state, so a fraction that was only
  // offered there never reached the guard that tells a whole number from a fraction.
  const live = rows.filter((row) => row.live);
  if (live.length === 0) { entry.note = 'tried ' + shown + ', but in no state could the step run, so no guard was asked about any of it'; return; }
  // Zero, a negative and a fraction are asked of a step on numbers. A value that is not a number and that the model refuses (a null, an undefined, a word)
  // is a probe of the type test: it is left out of the question and does not switch it off, so a list of 1, 2, 3 and null is asked for the same kinds as
  // a list of 1, 2 and 3. A step that the model lets take a value that is not a number is not a step on numbers. A list with no number in it is one of those,
  // because in a state where the step can run the model accepts some value of the list.
  if (live.some((row) => row.allowed && typeof row.value !== 'number')) { entry.note = 'tried ' + shown + '. They are not all numbers, so zero, a negative and a fraction are not asked for'; return; }
  const numeric = live.filter((row) => typeof row.value === 'number');
  const values = numeric.map((row) => row.value);
  const accepted = numeric.filter((row) => row.allowed).map((row) => row.value);
  const refused = numeric.filter((row) => row.refused).map((row) => row.value);
  const missing = [];
  const deadOnly = [];
  for (const [kind, is] of [['zero', (value) => value === 0], ['a negative', (value) => value < 0], ['a fraction', (value) => Number.isFinite(value) && !Number.isInteger(value)]]) {
    if (values.some((value) => is(value))) continue;
    missing.push(kind);
    if (rows.some((row) => !row.live && typeof row.value === 'number' && is(row.value))) deadOnly.push(kind);
  }
  if (accepted.length) {
    const least = Math.min(...accepted);
    const most = Math.max(...accepted);
    if (!refused.some((value) => value > most)) missing.push('a value above ' + most + ', the most the model allows');
    if (!refused.some((value) => value < least)) missing.push('a value below ' + least + ', the least the model allows');
  }
  if (missing.length) {
    const only = deadOnly.length ? ' where the step can run (' + english(deadOnly) + (deadOnly.length === 1 ? ' was' : ' were') + ' tried only in states where pre refuses every value, which asks no guard anything)' : '';
    fail('values:' + action.name, action.name + ' was tried with ' + shown + ' and the list is missing ' + english(missing) + only + '. A guard against a value nobody tried is never checked, so deleting it would pass. Add the values to params and let pre refuse them, or say why they cannot arrive with leavesOut', null);
    return;
  }
  entry.note = 'tried ' + shown;
}

// pinned:<step>. The value of a field after a step has to be said by a postcondition or an invariant. For every field that a step changed,
// other values are put in its place: the field's own values elsewhere in the model (at most 8 of them), one up and one down for a number, and
// the numbers and words that the postconditions of this step and the invariants write out, since a value the spec names is the one most
// likely to be let through. If one of them passes every postcondition and every invariant, nothing pins the field, and a defect that sets it
// wrongly cannot be seen. It is a sample: a value that is in none of those places is not asked about.
const POOL = 8;
const pool = new Map();
const poolCut = new Set(); // the fields that have more values in the model than the pool took
if (fielded) {
  for (const [at, state] of states.entries()) {
    if (off[at]) continue;
    for (const [field, value] of Object.entries(state)) {
      const book = pool.get(field) ?? new Map();
      pool.set(field, book);
      const key = canon(value);
      if (book.size < POOL) book.set(key, value);
      else if (!book.has(key)) poolCut.add(field);
    }
  }
}
const literalsOf = (fn) => {
  const found = { numbers: [], words: [] };
  let source;
  try { source = String(fn); } catch { return found; }
  for (const match of source.matchAll(/(?<![\w.$])\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w$])/g)) found.numbers.push(Number(match[0]));
  for (const match of source.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)) found.words.push(match[1] ?? match[2]);
  return found;
};
const namedBy = (functions) => {
  const named = { numbers: new Set(), words: new Set() };
  for (const fn of functions) {
    const found = literalsOf(fn);
    for (const number of found.numbers) named.numbers.add(number);
    for (const word of found.words) named.words.add(word);
  }
  return named;
};
const invariantNames = namedBy((model.invariants ?? []).map((invariant) => invariant.holds));
function others(field, actual, named) {
  const list = new Map(pool.get(field) ?? []);
  const add = (value) => list.set(canon(value), value);
  if (typeof actual === 'number' && Number.isFinite(actual)) { add(actual + 1); add(actual - 1); for (const number of named.numbers) add(number); for (const number of invariantNames.numbers) add(number); }
  if (typeof actual === 'string') { for (const word of named.words) add(word); for (const word of invariantNames.words) add(word); }
  list.delete(canon(actual));
  return [...list.values()];
}
// A result is noticed when a postcondition of the step or an invariant says no, or throws.
function noticed(action, before, after, param) {
  if (firstBad(action.post, before, after, param)) return true;
  return (model.invariants ?? []).some((invariant) => invariantBad(invariant, after));
}
function checkPinned(action) {
  const entry = register('pinned:' + action.name);
  const reason = action.pinned ?? model.pinned;
  if (reason !== undefined) { entry.note = 'left out on purpose: ' + reason; return; }
  const book = kept.get(action.name);
  if (!book) { entry.note = 'the step never ran, so no field was asked about'; return; }
  const free = action.free ?? {};
  const named = namedBy([action.post ?? []].flat());
  const asked = new Set();
  const loose = new Map();
  let rejected = 0;
  let most = 0; // the most other values any one field was asked about
  let done = 0;
  for (const { at, param, next } of book.list) {
    const before = states[at];
    done += 1;
    if ((done & 7) === 0) progress(() => 'asking which fields ' + action.name + ' pins, ' + done + ' of ' + book.list.length + ' transitions');
    // A result that a postcondition or an invariant already rejects is reported by that check. Putting another value in it says nothing more.
    if (noticed(action, before, next, param)) { rejected += 1; continue; }
    for (const field of new Set([...Object.keys(before), ...Object.keys(next)])) {
      if (canon(before[field]) === canon(next[field]) || Object.hasOwn(free, field)) continue;
      asked.add(field);
      if (loose.has(field)) continue;
      const alternatives = others(field, next[field], named);
      most = Math.max(most, alternatives.length);
      for (const other of alternatives) {
        if (!noticed(action, before, { ...next, [field]: structuredClone(other) }, param)) {
          loose.set(field, { at, label: labelOf(action, param), was: next[field], other });
          break;
        }
      }
    }
  }
  if (loose.size) {
    const found = [...loose];
    const shown = found.slice(0, 3);
    const names = english(shown.map(([field]) => field)) + (found.length > 3 ? ' and ' + (found.length - 3) + (found.length === 4 ? ' more field' : ' more fields') : '');
    const detail = shown.map(([field, at]) => 'after ' + at.label + ' ' + field + ' is ' + say(at.was) + ' and ' + say(at.other) + ' would pass too').join('; ');
    fail('pinned:' + action.name, 'nothing says what ' + names + (found.length === 1 ? ' is' : ' are') + ' after ' + action.name + ': ' + detail + '. Add a postcondition clause for ' + (found.length === 1 ? 'it' : 'them') + ', name the field under free with the reason, or write pinned on the step when all it does is build the input that the invariants judge', shown[0][1].at, shown[0][1].label);
    return;
  }
  const where = book.total > book.list.length ? ' on ' + book.list.length + ' of ' + book.total + ' transitions' : '';
  // Said on every pass, because a pass here is a sample. The values of a field that the model holds more of than the pool does are said to be cut.
  const cut = [...asked].filter((field) => poolCut.has(field));
  const sample = '. Each was asked against up to ' + most + ' other values, a sample and not a proof' + (cut.length ? ', and the model holds more values of ' + english(cut) + ' than the ' + POOL + ' it was asked with' : '');
  entry.note = asked.size ? [...asked].join(', ') + ' pinned' + where + sample : rejected ? 'every transition was already rejected by a postcondition or an invariant, so no field was asked about' : 'the step changes no field';
}
if (fielded) for (const action of model.actions) checkPinned(action);
for (const action of model.actions) if (action.params) checkValues(action);

// Liveness. Strong fairness: a run that avoids to forever must end in a closed set of states that all avoid to.
function components(allowed) {
  const index = new Array(states.length).fill(-1);
  const low = new Array(states.length).fill(0);
  const onStack = new Array(states.length).fill(false);
  const comp = new Array(states.length).fill(-1);
  const stack = [];
  const comps = [];
  let counter = 0;
  for (let root = 0; root < states.length; root += 1) {
    if (!allowed(root) || index[root] !== -1) continue;
    index[root] = low[root] = counter; counter += 1;
    stack.push(root);
    onStack[root] = true;
    const work = [[root, 0]];
    while (work.length) {
      const frame = work[work.length - 1];
      const v = frame[0];
      if (frame[1] < out[v].length) {
        const w = out[v][frame[1]][1];
        frame[1] += 1;
        if (!allowed(w)) continue;
        if (index[w] === -1) {
          index[w] = low[w] = counter; counter += 1;
          stack.push(w);
          onStack[w] = true;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
      } else {
        work.pop();
        if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
        if (low[v] === index[v]) {
          const members = [];
          let w;
          do { w = stack.pop(); onStack[w] = false; comp[w] = comps.length; members.push(w); } while (w !== v);
          comps.push(members);
        }
      }
    }
  }
  return { comp, comps };
}

const reverse = states.map(() => []);
states.forEach((_, i) => { for (const [, j] of out[i]) if (j >= 0) reverse[j].push(i); });
let fullGraph = null;

function checkLiveness(property) {
  const name = 'live:' + property.name;
  const entry = register(name);
  if (!exhaustive) { entry.ok = false; entry.message = 'not decided. The exploration stopped at a bound, so a state that looks stuck may only be unexplored. Raise MAX_STATES and MAX_DEPTH, or shrink the model'; entry.labels = []; entry.at = null; return; }
  const asked = (which, state) => {
    try { return Boolean(property[which](state)); } catch (error) { return cannotRead(`the liveness property ${property.name}: ${which} threw on ${say(state)}: ${why(error)}`); }
  };
  const goal = states.map((state) => asked('to', state));
  const from = states.map((state) => asked('from', state));
  const starts = from.map((isFrom, i) => isFrom && !goal[i]);
  const count = from.filter(Boolean).length;
  entry.count = count;
  if (count === 0) { entry.ok = false; entry.message = 'vacuous. No reachable state satisfies from, so nothing was checked'; entry.labels = []; entry.at = null; return; }
  const seeds = new Set();
  if ((property.fairness ?? 'strong') === 'strong') {
    fullGraph ??= components(() => true);
    fullGraph.comps.forEach((members, id) => {
      const closed = members.every((v) => out[v].every(([, w]) => fullGraph.comp[w] === id));
      if (closed && members.every((v) => !goal[v])) for (const v of members) seeds.add(v);
    });
  } else {
    const { comps } = components((v) => !goal[v]);
    comps.forEach((members) => {
      const loops = members.length > 1 || out[members[0]].some(([, w]) => w === members[0]);
      if (loops) for (const v of members) seeds.add(v);
    });
    states.forEach((_, v) => { if (!goal[v] && out[v].length === 0) seeds.add(v); });
  }
  // Every state that can reach a seed without passing through to.
  const doomed = new Set(seeds);
  const queue = [...seeds];
  while (queue.length) {
    const v = queue.shift();
    for (const u of reverse[v]) if (!goal[u] && !doomed.has(u)) { doomed.add(u); queue.push(u); }
  }
  const bad = starts.findIndex((isStart, i) => isStart && doomed.has(i));
  if (bad === -1) return;
  // The way from the bad state into the trap, staying away from to.
  const via = new Map([[bad, null]]);
  const walk = [bad];
  let trapped = seeds.has(bad) ? bad : -1;
  for (let at = 0; at < walk.length && trapped === -1; at += 1) {
    for (const [label, w] of out[walk[at]]) {
      if (goal[w] || via.has(w)) continue;
      via.set(w, [walk[at], label]);
      walk.push(w);
      if (seeds.has(w)) { trapped = w; break; }
    }
  }
  const tail = [];
  for (let at = trapped; via.get(at); at = via.get(at)[0]) tail.unshift(via.get(at)[1]);
  entry.ok = false;
  entry.message = 'from ' + say(states[bad]) + ' the run can stay away from to forever. It gets stuck at ' + say(states[trapped]);
  entry.labels = [...pathTo(bad), ...tail];
  entry.at = trapped;
}
for (const property of model.liveness ?? []) checkLiveness(property);

const level = exhaustive ? 'exhaustive' : 'bounded';
const deepest = depths.reduce((most, depth) => Math.max(most, depth), 0);
const describe = (name, entry) => {
  if (!entry.ok) {
    const trace = entry.labels?.length ? ' Steps: ' + entry.labels.join(', ') + '.' : '';
    const more = entry.more ? ' (and ' + entry.more + ' more)' : '';
    return entry.message + more + '.' + trace;
  }
  if (name.startsWith('inv:')) return entry.count + ' states checked, ' + level;
  if (name.startsWith('guard:')) {
    const style = refusalOf(model.actions.find((action) => 'guard:' + action.name === name));
    const how = style === 'throw' ? ', every refusal an error' : style === 'unchanged' ? ', every refusal the state back as it was' : '';
    return entry.count + ' enabled and refused cases agree with the implementation' + how + ', ' + level;
  }
  if (name.startsWith('post:')) return entry.count + ' transitions checked, ' + level;
  if (name.startsWith('values:') || name.startsWith('pinned:')) return entry.note ?? 'ok';
  if (name === 'pure') return 'no apply changed its input';
  if (name === 'deadlock') return 'every state has a step or is a stopping point, ' + level;
  if (name === 'coverage') return exhaustive ? 'every step was possible somewhere, ' + fired.size + ' of ' + model.actions.length : fired.size + ' of ' + model.actions.length + ' steps reached so far. Not decided on a bounded search';
  if (name.startsWith('live:')) return 'holds from ' + entry.count + ' states under ' + ((model.liveness.find((p) => 'live:' + p.name === name).fairness ?? 'strong')) + ' fairness, exhaustive';
  return 'ok';
};
// pinned asks about a sample of values, so its level is sampled in a search that is exhaustive, and bounded in one that is not.
const levelOf = (name) => (name.startsWith('live:') ? level : !exhaustive ? 'bounded' : name.startsWith('pinned:') ? 'sampled' : level);
const checks = [...results].map(([name, entry]) => ({ name, ok: entry.ok, level: levelOf(name), detail: describe(name, entry) }));

// Every opt-out is printed with its reason, next to the assumptions, so a reader sees what the model chose not to be asked.
const optOuts = [];
if (model.pinned !== undefined) optOuts.push('the model is not asked which fields its steps pin: ' + model.pinned);
for (const action of model.actions) {
  if (action.pinned !== undefined) optOuts.push(action.name + ' is not asked which fields it pins: ' + action.pinned);
  if (action.leavesOut !== undefined) optOuts.push(action.name + ' is not tried with every kind of value: ' + action.leavesOut);
  for (const [field, why] of Object.entries(action.free ?? {})) optOuts.push(action.name + ' may set ' + field + ' to anything the invariants allow: ' + why);
  if (action.refuses === false) optOuts.push(action.name + ' is not checked for refusing what pre forbids');
}
const assumptions = [...(model.assumptions ?? []), ...optOuts];

// Which limit ended the search, in words. The first sentence of a bounded search always starts with "The exploration stopped".
const stoppedText = [];
if (stoppedBy.has('states') || stoppedBy.has('depth')) stoppedText.push('The exploration stopped at ' + (Number.isFinite(MAX_DEPTH) ? MAX_STATES + ' states or depth ' + MAX_DEPTH : MAX_STATES + ' states') + '.');
if (stoppedBy.has('off-model')) stoppedText.push((stoppedText.length ? 'It also stopped' : 'The exploration stopped') + ' after following ' + MAX_OFF_MODEL + ' states that exist only because the code accepted a step the model forbids (MAX_OFF_MODEL).');

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ model: model.name, engine: ENGINE_VERSION, exhaustive, stoppedBy: [...stoppedBy], states: states.length, transitions, depth: deepest, assumptions, checks }, null, 2));
} else {
  console.log('Model ' + model.name + '. ' + states.length + ' states, ' + transitions + ' transitions, deepest path ' + deepest + '.');
  console.log(exhaustive
    ? 'Exhaustive. Every reachable state was visited, so a pass is a proof for this model and these bounds.'
    : 'BOUNDED. ' + stoppedText.join(' ') + ' A pass means nothing was found in what was visited, not a proof.');
  for (const line of assumptions) console.log('  assumes ' + line);
  for (const check of checks) console.log((check.ok ? 'pass' : 'FAIL') + '  ' + check.name + '. ' + check.detail);
}
process.exitCode = checks.every((check) => check.ok) ? 0 : 1;
