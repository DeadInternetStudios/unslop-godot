// Asking the real Godot binary whether a project's scripts load.
//
// Measured on Godot 4.7.2 (docs/phase0.md):
//   - `--check-only --script x.gd` exits 0 even when x.gd has parse errors, so the
//     exit code means nothing; the errors are on stderr as
//         SCRIPT ERROR: Parse Error: <message>
//                   at: GDScript::reload (res://x.gd:12)
//   - `--import` writes `.godot/` and a `.gd.uid` next to every script, so the engine
//     only ever runs on a throw-away copy of the project, never on the user's folder.
//   - the analyzer does not reject unknown members on a typed native object; those
//     fail only when the line runs. The engine is an oracle for syntax, names and
//     base classes, not for every mistake this tool looks for.
//   - `--headless` still lets a project with OpenXR enabled raise a native alert on
//     macOS, so every run also passes `--xr-mode off` (see SAFE_FLAGS).

import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { readProject } from '../project/godot-config.mjs';
import { mergeOverride } from './override.mjs';

// Loads every file listed in the manifest so the engine parses and analyzes it. With `--deep`
// a scene is also built (its scripts' `_init` run) and freed at once, never added to the tree,
// so no `_ready` runs. The markers go to the error stream, where the engine's own messages go,
// so a message is read in the order it was printed. The two streams of a pipe arrive in any
// order, and a message was once credited to the file after the one it was about.
const CHECK_SCRIPT = `extends SceneTree
func _init() -> void:
	var args := OS.get_cmdline_user_args()
	var paths := FileAccess.get_file_as_string(args[0]).split("\\n", false)
	var deep := args.has("--deep")
	for p in paths:
		printerr("@@UNSLOP_FILE@@ ", p)
		var res = ResourceLoader.load(p, "", ResourceLoader.CACHE_MODE_IGNORE)
		if res == null:
			printerr("@@UNSLOP_UNLOADED@@ ", p)
		elif deep and res is PackedScene:
			var node = res.instantiate()
			if node == null:
				printerr("@@UNSLOP_UNBUILT@@ ", p)
			else:
				node.free()
	printerr("@@UNSLOP_DONE@@")
	quit()
`;

const CANDIDATES = [
  '/Applications/Godot.app/Contents/MacOS/Godot',
  '/Applications/Godot_mono.app/Contents/MacOS/Godot',
  '/usr/local/bin/godot',
  '/opt/homebrew/bin/godot',
  '/usr/bin/godot',
  '/usr/bin/godot4',
  '/snap/bin/godot',
];

// `--version` exits before the engine opens a window, but it gets a home of its own like every other run.
function versionOf(bin) {
  const home = mkdtempSync(join(tmpdir(), 'unslop-home-'));
  try {
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, ...isolatedEnv(home) } });
    if (r.error) return { why: `could not run it: ${r.error.code ?? r.error.message}` };
    if (r.status !== 0) return { why: `--version exited with ${r.status ?? r.signal}` };
    const m = /^(\d+\.\d+(?:\.\d+)?)\.([a-z]+\d*)/.exec(r.stdout.trim());
    return m ? { full: r.stdout.trim().split('\n')[0], version: m[1], channel: m[2] } : { why: `unrecognised version text: ${r.stdout.trim().slice(0, 40)}` };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

/**
 * Every Godot binary found, with its version. `onSkip(path, why)` hears about a file that is not
 * a usable engine. `search: false` looks at `explicit` and the environment variables only.
 */
export function findGodotBinaries({ explicit, onSkip, search = true } = {}) {
  const paths = [];
  const named = new Set();
  if (explicit) { paths.push(explicit); named.add(explicit); }
  for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) if (process.env[key]) { paths.push(process.env[key]); named.add(process.env[key]); }
  if (search) {
    const lookup = process.platform === 'win32' ? 'where' : 'which';
    // A lookup for both names can print one path and still exit with a failure.
    for (const name of ['godot', 'godot4']) {
      const match = spawnSync(lookup, [name], { encoding: 'utf8' });
      if (match.status === 0) paths.push(...match.stdout.split(/\r?\n/).filter(Boolean));
    }
    paths.push(...CANDIDATES);
    const cache = join(homedir(), '.cache', 'unslop-godot', 'godot');
    if (existsSync(cache)) {
      for (const d of readdirSync(cache)) paths.push(join(cache, d, 'Godot.app', 'Contents', 'MacOS', 'Godot'), join(cache, d, 'godot'));
    }
    if (process.platform === 'darwin') paths.push('/Applications/Godot 4.8.app/Contents/MacOS/Godot');
  }
  const found = [];
  const seen = new Set();
  for (const p of paths) {
    if (seen.has(p)) continue;
    seen.add(p);
    if (!existsSync(p)) {
      // A path somebody named (the argument, or one of the variables) is told about; a path the
      // search only guesses at stays quiet, because most of them are not there on any machine.
      if (named.has(p)) onSkip?.(p, 'there is no file there');
      continue;
    }
    const v = versionOf(p);
    if (v.why) onSkip?.(p, v.why);
    else found.push({ path: p, ...v });
  }
  return found;
}

/** One plain sentence for each named path that could not be used, for the commands to print. */
export function namedSkipSentences(skipped) {
  return skipped.map((s) => (s.why === 'there is no file there'
    ? `The path you named, ${s.path}, is not a file.`
    : `The path you named, ${s.path}, is not a usable Godot: ${s.why}.`));
}

/** The binary closest to `want` ("4.2"): the same minor if present, else the nearest newer, else the newest. */
export function pickGodot(binaries, want) {
  if (!binaries.length) return null;
  if (!want) return binaries[0];
  const same = binaries.find((b) => b.version.startsWith(want));
  return same ?? binaries[0];
}

const SKIP = new Set(['.git', '.godot', '.import', '.mono', 'node_modules', '.agents', '.claude', '.cursor', '.codex', '.unslop']);

// The folders this process made for engine runs: the copy of a project (with its override.cfg) and
// the home of each run. A run removes its own when it ends; the reaper below removes the rest when
// the tool is stopped first, so a Ctrl-C does not leave a copy of somebody's project in the temp folder.
const TEMP = new Set();

function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  TEMP.add(dir);
  installReaper();
  return dir;
}

function dropTemp(dir) {
  TEMP.delete(dir);
  removeTree(dir);
}

// A copy keeps each folder's mode, and a read-only folder (common in unpacked asset packs)
// cannot be emptied. Make the tree writable and try once more.
function removeTree(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    unlock(dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

function unlock(dir) {
  try { chmodSync(dir, 0o700); } catch { return; }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) unlock(join(dir, entry.name));
  }
}

// cpSync can rewrite a relative link to point at the ORIGINAL override.cfg.
// Resolve chains once, reject escapes, and anchor every link inside the copy.
function localTarget(root, src) {
  let real;
  try { real = realpathSync.native(src); }
  catch { throw new Error(`Cannot copy ${relative(root, src)}. The link does not resolve.`); }
  const rel = relative(root, real);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
    throw new Error(`Cannot copy ${relative(root, src)}. Its link points outside the project. Put the dependency inside the project or use a static scan.`);
  }
  return real;
}

// .gdignore blocks editor indexing, but Godot still loads e.g.
// preload("res://tools/base.gd"). Copy only explicitly referenced files and
// follow their text dependencies. Never walk the rest of a raw asset pack.
const PROJECT_TEXT = /\.(?:godot|gd|tscn|tres|gdshader|gdshaderinc|gdextension|cs|cfg|import)$/i;
function copyIgnoredFiles(root, dest, ignored, sources) {
  const literals = /(?:["']\*?res:\/\/([^"'\r\n]+)["']|(?:\b(?:preload|load)\s*\(\s*|\bextends\s+|#include\s+|\bpath\s*=\s*)["'](?!\*?res:\/\/)([^"'\r\n]+)["'])/g;
  for (const source of sources) {
    for (const [, absolute, local] of readFileSync(source, 'utf8').matchAll(literals)) {
      const path = absolute ? resolve(root, absolute) : resolve(dirname(source), local);
      const folder = ignored.find((dir) => path.startsWith(dir + sep));
      if (!folder || !existsSync(path)) continue;
      const out = join(dest, relative(root, path));
      if (existsSync(out)) continue;
      const real = localTarget(root, path);
      if (!lstatSync(real).isFile()) continue;
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(join(dest, relative(root, folder), '.gdignore'), '');
      copyFileSync(real, out);
      if (PROJECT_TEXT.test(path)) sources.push(path);
    }
  }
}

function copyProject(root, dest) {
  const ignored = [], sources = [];
  cpSync(root, dest, {
    recursive: true,
    filter(src, out) {
      if (src === root) return true;
      if (SKIP.has(basename(src))) return false;
      const stat = lstatSync(src);
      if (stat.isSymbolicLink()) {
        const real = localTarget(root, src);
        const target = join(dest, relative(root, real));
        symlinkSync(relative(dirname(out), target) || '.', out, lstatSync(real).isDirectory() ? 'dir' : 'file');
        return false;
      }
      if (stat.isDirectory() && existsSync(join(src, '.gdignore'))) {
        ignored.push(src);
        return false;
      }
      if (stat.isFile() && PROJECT_TEXT.test(src)) sources.push(src);
      return true;
    },
  });
  if (ignored.length) copyIgnoredFiles(root, dest, ignored, sources);
  return ignored.map((dir) => relative(root, dir).split(sep).join('/')).sort();
}

/** A throw-away copy of the project, without caches. `release()` hands the folder to a person to look at. */
export function makeSandbox(root) {
  const dir = tempDir('unslop-godot-');
  const dest = join(dir, 'project');
  try {
    const ignoredDirs = copyProject(realpathSync.native(root), dest);
    return { dir, root: dest, ignoredDirs, cleanup: () => dropTemp(dir), release: () => TEMP.delete(dir) };
  } catch (error) {
    dropTemp(dir);
    throw error;
  }
}

/**
 * Flags every engine run starts with: no window, no sound, no XR runtime.
 * `--headless` alone is not enough on macOS. A project with OpenXR enabled still raises the
 * native alert "OpenXR was requested but failed to start" and the run waits for a click
 * (measured on 4.7.2 with the official XR demos, which took 5 to 19 s each instead of 3 s).
 */
export const SAFE_FLAGS = ['--headless', '--audio-driver', 'Dummy', '--xr-mode', 'off'];

/**
 * The environment that gives an engine run a home of its own. On macOS every launch of the
 * Godot app goes through AppKit's window restoration, and a launch that dies leaves "Godot
 * quit unexpectedly while reopening windows" for the next one: a native dialog that holds a
 * headless run until somebody clicks it, then the next run meets it again (measured on
 * macOS 27.2 with Godot 4.2.2 and 4.7.2). The saved state is per user, so a run that has its
 * own home can neither read nor leave that state, and `user://` stays out of the real
 * Library as well. `NSHomeDirectory()` ignores HOME and obeys CFFIXED_USER_HOME, so both are set.
 */
export function isolatedEnv(home, platform = process.platform) {
  const env = {
    HOME: home,
    CFFIXED_USER_HOME: home,
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
  };
  if (platform === 'win32') {
    Object.assign(env, { USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') });
  }
  return env;
}

// An engine run that crashes is a sign that something is wrong with the probe or the build.
// Starting more of them only piles up crash reports, so the first crash ends engine use for
// this process: every later run is refused with a plain message.
export const MAX_CRASHES = 1;
const health = { crashes: 0 };

export function resetEngineHealth() {
  health.crashes = 0;
}

const CRASH_RE = /handle_crash: Program crashed|CrashHandlerException/;

const LIVE = new Set();
let reaperInstalled = false;

/** Signal the engine and anything it started: on POSIX each run is its own process group. */
function signalTree(child, signal) {
  try {
    if (process.platform !== 'win32') process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    try { child.kill(signal); } catch { /* already gone */ }
  }
}

/** An engine process must never outlive the tool that started it, and neither may the folders it ran in. */
function installReaper() {
  if (reaperInstalled) return;
  reaperInstalled = true;
  const reap = () => {
    for (const child of LIVE) signalTree(child, 'SIGKILL');
    for (const dir of TEMP) {
      try { removeTree(dir); } catch { /* the temp folder is the system's to clean */ }
    }
    TEMP.clear();
  };
  process.on('exit', reap);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(sig, () => { reap(); process.kill(process.pid, sig); });
  }
}

/**
 * Runs the engine with SAFE_FLAGS first and a home of its own. Callers pass only what is
 * specific to their run. Resolves with { code, signal, out, timedOut, crashed, refused }.
 * A run that exceeds `timeoutMs` is asked to quit (SIGTERM) and killed `killGraceMs` later.
 */
export function runGodot(bin, args, { cwd, timeoutMs = 120_000, env, isolate = true, killGraceMs = 3000 } = {}) {
  return new Promise((resolve) => {
    if (health.crashes >= MAX_CRASHES) {
      resolve({ code: -1, signal: null, out: 'The engine crashed earlier in this run, so no more engine runs are started.', timedOut: false, crashed: false, refused: true });
      return;
    }
    installReaper();
    const home = isolate ? tempDir('unslop-home-') : null;
    const childEnv = { ...process.env, ...(home ? isolatedEnv(home) : {}), ...env };
    const child = spawn(bin, [...SAFE_FLAGS, ...args], { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    LIVE.add(child);
    let out = '';
    const take = (d) => { out += d.toString('utf8'); };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    let timedOut = false;
    let settled = false;
    let killer = null;
    let drain = null;
    const settle = (code, signal, failure) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killer);
      clearTimeout(drain);
      signalTree(child, 'SIGKILL');
      LIVE.delete(child);
      child.stdout.destroy();
      child.stderr.destroy();
      if (home) dropTemp(home);
      const crashed = !failure && (CRASH_RE.test(out) || (!!signal && !timedOut));
      if (crashed) health.crashes++;
      resolve({ code, signal, out: failure ?? out, timedOut, crashed, refused: false });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      signalTree(child, 'SIGTERM');
      killer = setTimeout(() => signalTree(child, 'SIGKILL'), killGraceMs);
    }, timeoutMs);
    child.on('exit', (code, signal) => {
      // Something the engine started can hold the pipes open after it has gone; do not wait for it.
      drain = setTimeout(() => settle(code, signal), 1000);
    });
    child.on('close', (code, signal) => settle(code, signal));
    child.on('error', (err) => settle(-1, null, String(err)));
  });
}

/** An empty project in a temp folder, for probes that need an engine but not the user's code. */
export function makeEmptyProject(name = 'probe') {
  const dir = tempDir('unslop-godot-empty-');
  writeFileSync(join(dir, 'project.godot'), `config_version=5\n\n[application]\nconfig/name="${name}"\n`);
  return { root: dir, cleanup: () => dropTemp(dir) };
}

const ERROR_RE = /SCRIPT ERROR: ([^\n]*?)\n\s+at: GDScript::reload \((res:\/\/[^:)]+):(\d+)\)/g;
const WARNING_RE = /SCRIPT WARNING: ([^\n]*?)\n\s+at: GDScript::reload \((res:\/\/[^:)]+):(\d+)\)/g;

// Godot 4.2 colours its messages even when stdout is a pipe (\x1b[1;35mSCRIPT ERROR:\x1b[0;95m ...);
// 4.7 does not. The messages are matched on plain text.
const ANSI_RE = /\x1b\[[0-9;]*m/g;
export const plain = (text) => text.replace(ANSI_RE, '');

/**
 * Engine messages that say more about how the check runs than about the project.
 * `--script` mode does not create autoloads, so a script that names one is told the
 * identifier is unknown, whether it is spelled right or not.
 */
function noiseReason(message, autoloads) {
  const m = /^Compile Error: Identifier not found: (\w+)$/.exec(message) ?? /^Identifier "(\w+)" not declared in the current scope\.$/.exec(message);
  if (m && autoloads.has(m[1])) return `${m[1]} is an autoload, and the check does not start autoloads`;
  return null;
}

// What the engine prints about itself while it shuts down or when the machine has no graphics:
// it says nothing about the project.
export const HOST_NOISE = /resources still in use at exit|ObjectDB instances were leaked|leaked at exit|RID allocations of type|\bVulkan\b|\bOpenGL\b|audio driver|\bOpenXR\b/i;

// Printed after a script fails to load, and always about an error that is reported on its own.
// Group 1 or 2 is the script the line is about.
const CONSEQUENCE = /^Failed to load script "res:\/\/([^"]+)" with error "(?:Parse error|Compilation failed)"|^Failed loading resource: res:\/\/(\S+\.gd)\b/;

/**
 * Messages the engine prints for a file that are not script errors: a scene that names a file
 * that is not there, a node it cannot create. Each is a line `ERROR: text` or `WARNING: text`
 * (the engine's source location follows on the next line and is dropped). The file is the one
 * the check was loading when the message appeared.
 */
function genericProblems(body, scriptErrorFiles) {
  const problems = [];
  let file = null;
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mark = /^@@UNSLOP_FILE@@ res:\/\/(.+)/.exec(line);
    if (mark) { file = mark[1]; continue; }
    const m = /^(ERROR|WARNING): (.*)$/.exec(line);
    if (!m || !file) continue;
    const message = m[2].trim();
    if (HOST_NOISE.test(message)) continue;
    const consequence = CONSEQUENCE.exec(message);
    if (consequence && (scriptErrorFiles.has(file) || scriptErrorFiles.has(consequence[1] ?? consequence[2]))) continue;
    const at = /^\s+at: (.*)$/.exec(lines[i + 1] ?? '');
    problems.push({ file, level: m[1] === 'ERROR' ? 'error' : 'warning', message, where: at ? at[1].trim() : null });
  }
  return problems;
}

/**
 * Turn the engine's output into `errors` (script errors, what to report), `warnings` (script
 * warnings, printed only when the run asked for them), `problems` (other messages tied to
 * the file being loaded) and `suppressed` (noise it printed because of how the check runs,
 * with the reason).
 */
export function parseOracleOutput(raw, { autoloads = new Set() } = {}) {
  const out = plain(raw);
  const finished = out.includes('@@UNSLOP_DONE@@');
  const body = finished ? out.slice(0, out.indexOf('@@UNSLOP_DONE@@')) : out;
  const errors = [];
  const warnings = [];
  const suppressed = [];
  const seen = new Set();
  for (const m of out.matchAll(ERROR_RE)) {
    const message = m[1].replace(/^Parse Error: /, '');
    const key = `${m[2]}:${m[3]}:${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = { file: m[2].slice('res://'.length), line: Number(m[3]), message };
    const reason = noiseReason(message, autoloads);
    if (reason) suppressed.push({ ...entry, reason });
    else errors.push(entry);
  }
  for (const m of out.matchAll(WARNING_RE)) {
    const key = `w:${m[2]}:${m[3]}:${m[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    warnings.push({ file: m[2].slice('res://'.length), line: Number(m[3]), message: m[1] });
  }
  // Paths such as "Menu UI/Start Game.tscn" extend to the end of the marker line.
  const unloaded = [...out.matchAll(/^@@UNSLOP_UNLOADED@@ res:\/\/(.+)/gm)].map((m) => m[1]);
  const unbuilt = [...out.matchAll(/^@@UNSLOP_UNBUILT@@ res:\/\/(.+)/gm)].map((m) => m[1]);
  const checked = [...out.matchAll(/^@@UNSLOP_FILE@@ res:\/\/(.+)/gm)].map((m) => m[1]);
  // a script whose only error was set aside (an autoload name) fails to load all the same, and that is not news either
  const problems = genericProblems(body, new Set([...errors, ...suppressed].map((e) => e.file)));
  return { errors, warnings, problems, suppressed, unloaded, unbuilt, checked, finished };
}

/** Names of the autoloads in the project's project.godot. */
export function autoloadNames(projectRoot) {
  const file = join(projectRoot, 'project.godot');
  if (!existsSync(file)) return new Set();
  return new Set(readProject(readFileSync(file, 'utf8')).autoloads.keys());
}

/**
 * Ask the engine to load `files` (project-relative paths). Returns what it printed.
 * Works on a copy; the original folder is never touched.
 *
 * Options: `godot` (the binary), `timeoutMs` (for each engine run), `keep` (leave the copy
 * for a person to look at), `override` (entries for the copy's override.cfg, merged with the
 * one the project has), `warnings` (also print script warnings: runs the checking step with the
 * local debugger, which does not stop at errors), `deep` (also build each scene).
 */
export async function askEngine(projectRoot, files, { godot, timeoutMs = 120_000, keep = false, override = null, warnings = false, deep = false } = {}) {
  const sandbox = makeSandbox(projectRoot);
  const started = Date.now();
  try {
    const checker = join(sandbox.dir, 'unslop_check.gd');
    const manifest = join(sandbox.dir, 'manifest.txt');
    writeFileSync(checker, CHECK_SCRIPT);
    writeFileSync(manifest, `${files.map((f) => `res://${f}`).join('\n')}\n`);
    if (override?.length) {
      const file = join(sandbox.root, 'override.cfg');
      writeFileSync(file, mergeOverride(existsSync(file) ? readFileSync(file, 'utf8') : '', override));
    }
    const base = ['--path', sandbox.root];
    const imported = await runGodot(godot, [...base, '--import'], { cwd: sandbox.root, timeoutMs });
    const debug = warnings ? ['--debug', '--ignore-error-breaks'] : [];
    const checked = await runGodot(godot, [...base, ...debug, '--script', checker, '--', manifest, ...(deep ? ['--deep'] : [])], { cwd: sandbox.root, timeoutMs });
    return {
      ...parseOracleOutput(checked.out, { autoloads: autoloadNames(projectRoot) }),
      timedOut: imported.timedOut || checked.timedOut,
      crashed: imported.crashed || checked.crashed,
      refused: imported.refused || checked.refused,
      ms: Date.now() - started,
      raw: plain(checked.out),
      ignoredDirs: sandbox.ignoredDirs,
      sandbox: keep ? sandbox.root : null,
    };
  } finally {
    if (keep) sandbox.release();
    else sandbox.cleanup();
  }
}
