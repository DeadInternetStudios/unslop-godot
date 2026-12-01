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
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { readProject } from '../project/godot-config.mjs';

const CHECK_SCRIPT = `extends SceneTree
# Loads every script listed in the manifest so the engine parses and analyzes it.
func _init() -> void:
	var manifest := OS.get_cmdline_user_args()
	var paths := FileAccess.get_file_as_string(manifest[0]).split("\\n", false)
	for p in paths:
		print("@@UNSLOP_FILE@@ ", p)
		var res = ResourceLoader.load(p, "", ResourceLoader.CACHE_MODE_IGNORE)
		if res == null:
			print("@@UNSLOP_UNLOADED@@ ", p)
	print("@@UNSLOP_DONE@@")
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

function versionOf(bin) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 20_000 });
  if (r.error || r.status !== 0) return null;
  const m = /^(\d+\.\d+(?:\.\d+)?)\.([a-z]+\d*)/.exec(r.stdout.trim());
  return m ? { full: r.stdout.trim().split('\n')[0], version: m[1], channel: m[2] } : null;
}

/** Every Godot binary found, newest first, with its version. */
export function findGodotBinaries({ explicit } = {}) {
  const paths = [];
  if (explicit) paths.push(explicit);
  for (const key of ['UNSLOP_GODOT', 'GODOT', 'GODOT4']) if (process.env[key]) paths.push(process.env[key]);
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['godot', 'godot4'], { encoding: 'utf8' });
  if (which.status === 0) paths.push(...which.stdout.split('\n').filter(Boolean));
  paths.push(...CANDIDATES);
  const cache = join(homedir(), '.cache', 'unslop-godot', 'godot');
  if (existsSync(cache)) {
    for (const d of readdirSync(cache)) paths.push(join(cache, d, 'Godot.app', 'Contents', 'MacOS', 'Godot'), join(cache, d, 'godot'));
  }
  const found = [];
  const seen = new Set();
  for (const p of paths) {
    if (seen.has(p) || !existsSync(p)) continue;
    seen.add(p);
    const v = versionOf(p);
    if (v) found.push({ path: p, ...v });
  }
  return found;
}

/** The binary closest to `want` ("4.2"): the same minor if present, else the nearest newer, else the newest. */
export function pickGodot(binaries, want) {
  if (!binaries.length) return null;
  if (!want) return binaries[0];
  const same = binaries.find((b) => b.version.startsWith(want));
  return same ?? binaries[0];
}

const SKIP = new Set(['.git', '.godot', '.import', '.mono', 'node_modules']);

/** A throw-away copy of the project, without caches. */
export function makeSandbox(root) {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-godot-'));
  const dest = join(dir, 'project');
  cpSync(root, dest, {
    recursive: true,
    filter: (src) => !SKIP.has(src.split('/').pop()),
  });
  return { dir, root: dest, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Flags every engine run starts with: no window, no sound, no XR runtime.
 * `--headless` alone is not enough on macOS. A project with OpenXR enabled still raises the
 * native alert "OpenXR was requested but failed to start" and the run waits for a click
 * (measured on 4.7.2 with the official XR demos, which took 5 to 19 s each instead of 3 s).
 */
export const SAFE_FLAGS = ['--headless', '--audio-driver', 'Dummy', '--xr-mode', 'off'];

/** Runs the engine with SAFE_FLAGS first. Callers pass only what is specific to their run. */
export function runGodot(bin, args, { cwd, timeoutMs = 120_000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(bin, [...SAFE_FLAGS, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const take = (d) => { out += d.toString('utf8'); };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, timedOut }); });
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: -1, out: String(err), timedOut: false }); });
  });
}

/** An empty project in a temp folder, for probes that need an engine but not the user's code. */
export function makeEmptyProject(name = 'probe') {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-godot-empty-'));
  writeFileSync(join(dir, 'project.godot'), `config_version=5\n\n[application]\nconfig/name="${name}"\n`);
  return { root: dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const ERROR_RE = /SCRIPT ERROR: ([^\n]*?)\n\s+at: GDScript::reload \((res:\/\/[^:)]+):(\d+)\)/g;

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

/**
 * Turn the engine's stderr into `errors` (what to report) and `suppressed` (noise it
 * printed because of how the check runs, with the reason).
 */
export function parseOracleOutput(out, { autoloads = new Set() } = {}) {
  const errors = [];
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
  const unloaded = [...out.matchAll(/@@UNSLOP_UNLOADED@@ (res:\/\/\S+)/g)].map((m) => m[1].slice('res://'.length));
  return { errors, suppressed, unloaded, finished: out.includes('@@UNSLOP_DONE@@') };
}

/** Names of the autoloads in the project's project.godot. */
export function autoloadNames(projectRoot) {
  const file = join(projectRoot, 'project.godot');
  if (!existsSync(file)) return new Set();
  return new Set(readProject(readFileSync(file, 'utf8')).autoloads.keys());
}

/**
 * Ask the engine to load `files` (project-relative paths). Returns the errors it printed.
 * Works on a copy; the original folder is never touched.
 */
export async function askEngine(projectRoot, files, { godot, timeoutMs = 120_000, keep = false } = {}) {
  const sandbox = makeSandbox(projectRoot);
  const started = Date.now();
  try {
    const checker = join(sandbox.dir, 'unslop_check.gd');
    const manifest = join(sandbox.dir, 'manifest.txt');
    writeFileSync(checker, CHECK_SCRIPT);
    writeFileSync(manifest, `${files.map((f) => `res://${f}`).join('\n')}\n`);
    const base = ['--path', sandbox.root];
    const imported = await runGodot(godot, [...base, '--import'], { cwd: sandbox.root, timeoutMs });
    const checked = await runGodot(godot, [...base, '--script', checker, '--', manifest], { cwd: sandbox.root, timeoutMs });
    return {
      ...parseOracleOutput(checked.out, { autoloads: autoloadNames(projectRoot) }),
      timedOut: imported.timedOut || checked.timedOut,
      ms: Date.now() - started,
      raw: checked.out,
      sandbox: keep ? sandbox.root : null,
    };
  } finally {
    if (!keep) sandbox.cleanup();
  }
}
