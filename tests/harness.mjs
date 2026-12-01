// The fixture harness: a fixture is a file or a folder of Godot code with the findings it
// must produce written next to the lines that cause them.
//
//   var x = 1 + None   #~ A003        this line must raise A003, and nothing else may fire
//   position.x += 2    #~ D001, V012  several rules on one line
//
// Markers sit in a comment at the end of the line: `#~` in .gd, `;~` in scenes, resources and
// project.godot, `//~` in shaders. The harness removes them before the scan, so line numbers
// are the same and the engine would see clean code.
//
// A `#! godot 4.2` line anywhere in a script sets the project's version (default 4.3).
// `bad*` fixtures must match their markers exactly. `good*` fixtures must raise nothing.
// `bad.fixed.gd` is what `fix --tier auto` makes of `bad.gd`; its own markers are what is left
// to find afterwards. `bad.fixed-review.gd` is the same for `--tier review`. A shader fixture
// is `bad.gdshader`, `good.gdshader`, `bad.fixed.gdshader`. A folder fixture `bad-menu/` has its
// fixed versions in folders too, `bad-menu.fixed-review/`, holding only the files the fix changes.

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { lib } from './helpers.mjs';

const { openProject } = await lib('project/project.mjs');
const { scanProject } = await lib('engine/scan.mjs');
const { applyFixes } = await lib('fix/apply.mjs');
await lib('rules/index.mjs');

export const DEFAULT_GODOT = '4.3';
const SYNTAX = { '.gd': '#~', '.tscn': ';~', '.tres': ';~', '.godot': ';~', '.cfg': ';~', '.gdshader': '//~', '.gdshaderinc': '//~' };
const IDS = '[A-Z]\\d{3}';

function markerPattern(token) {
  const escaped = token.replace(/[/#;~]/g, '\\$&');
  return new RegExp(`[ \\t]*${escaped}[ \\t]*(${IDS}(?:[ \\t]*,[ \\t]*${IDS})*)[ \\t]*(\\r?)$`);
}

/** Remove the markers; return the clean text and where each one stood. */
export function stripMarkers(text, ext) {
  const token = SYNTAX[ext];
  if (!token) return { text, marks: [] };
  const re = markerPattern(token);
  const marks = [];
  const lines = text.split('\n').map((line, i) => {
    const m = re.exec(line);
    if (!m) return line;
    for (const id of m[1].split(',')) marks.push({ line: i + 1, id: id.trim() });
    return line.slice(0, m.index) + m[2];
  });
  return { text: lines.join('\n'), marks };
}

function readTree(dir) {
  const out = {};
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const abs = join(d, name);
      if (statSync(abs).isDirectory()) walk(abs);
      else out[relative(dir, abs).split(sep).join('/')] = readFileSync(abs, 'utf8');
    }
  };
  walk(dir);
  return out;
}

// Actions the fixtures' scripts use, so R002 does not fire in fixtures that are about something else.
const FIXTURE_ACTIONS = ['left', 'right', 'up', 'down', 'jump'];

export function projectGodot(version, mainScene = null) {
  const main = mainScene ? `run/main_scene="res://${mainScene}"\n` : '';
  const input = FIXTURE_ACTIONS.map((a) => `${a}={\n"deadzone": 0.5,\n"events": []\n}\n`).join('');
  return `config_version=5\n\n[application]\n\nconfig/name="fixture"\n${main}config/features=PackedStringArray("${version}")\n\n[input]\n\n${input}`;
}

/** Read a fixture (a file, or a folder that is a whole project) into clean files and expected marks. */
export function loadFixture(path) {
  const isDir = statSync(path).isDirectory();
  const raw = isDir ? readTree(path) : { [basename(path)]: readFileSync(path, 'utf8') };
  const files = {};
  const expected = [];
  let godot = null;
  for (const [rel, text] of Object.entries(raw)) {
    const ext = extname(rel);
    const { text: clean, marks } = stripMarkers(text, ext);
    files[rel] = clean;
    for (const m of marks) expected.push({ file: rel, line: m.line, id: m.id });
    const pragma = /^#!\s*godot\s+(\d+\.\d+(?:\.\d+)?)/m.exec(clean);
    if (pragma && !godot) godot = pragma[1];
  }
  // A script on its own names files it never ships (res://enemy.tscn). They exist as stubs, so
  // R012 and F002 stay out of fixtures that are about something else. Folder fixtures are exact.
  if (!isDir) {
    for (const text of Object.values(files)) {
      for (const m of text.matchAll(/["']res:\/\/([^"'\s:{%*]+)["']/g)) {
        if (files[m[1]] !== undefined || m[1].endsWith('/')) continue;
        files[m[1]] = m[1].endsWith('.tscn') ? '[gd_scene format=3]\n\n[node name="Stub" type="Node"]\n' : '';
      }
    }
  }
  // A project with scenes has a main scene, so P003 does not fire in fixtures about something else.
  const firstScene = Object.keys(files).filter((f) => f.endsWith('.tscn')).sort()[0] ?? null;
  if (!files['project.godot']) files['project.godot'] = projectGodot(godot ?? DEFAULT_GODOT, firstScene);
  return { path, name: basename(path), isDir, files, expected, godot: godot ?? DEFAULT_GODOT };
}

/** Write files to a temp project and run `fn(project, root)`. The folder is always removed. */
export function withProject(files, fn, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-fixture-'));
  try {
    for (const [rel, text] of Object.entries(files)) {
      const abs = join(root, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, text);
    }
    const project = openProject(root, options);
    return fn(project, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Scan a fixture's files. */
export function scanFiles(files, { skip, only } = {}) {
  return withProject(files, (project) => {
    const result = scanProject(project, { skip, only });
    return {
      findings: result.findings.map((f) => ({ file: f.file, line: f.line, id: f.id, message: f.message, severity: f.severity, fix: f.fix })),
      internalErrors: result.internalErrors,
    };
  });
}

/** Run the real fixer on a temp copy of the files, twice. Returns the files after and the second run's report. */
export function fixFiles(files, { tiers = ['auto'] } = {}) {
  return withProject(files, (project, root) => {
    const first = applyFixes(root, { tiers, allowDirty: true });
    const after = {};
    for (const rel of Object.keys(files)) after[rel] = readFileSync(join(root, rel), 'utf8');
    const second = applyFixes(root, { tiers, allowDirty: true });
    const leftovers = scanProject(openProject(root), {}).findings.map((f) => ({ file: f.file, line: f.line, id: f.id, message: f.message }));
    return { first, second, after, leftovers };
  });
}

/** Compare expected marks with findings as multisets. Returns a list of plain sentences. */
export function compareMarks(expected, findings) {
  const key = (x) => `${x.file}:${x.line}:${x.id}`;
  const left = new Map();
  for (const e of expected) left.set(key(e), (left.get(key(e)) ?? 0) + 1);
  const problems = [];
  for (const f of findings) {
    const k = key(f);
    if (left.get(k)) left.set(k, left.get(k) - 1);
    else problems.push(`unexpected ${f.id} at ${f.file}:${f.line}: ${f.message}`);
  }
  for (const [k, n] of left) for (let i = 0; i < n; i++) problems.push(`missing ${k.split(':')[2]} at ${k.split(':')[0]}:${k.split(':')[1]}`);
  return problems;
}

/** Run one fixture of kind bad or good. */
export function checkFixture(path, kind) {
  const fx = loadFixture(path);
  const run = scanFiles(fx.files);
  const problems = [];
  for (const e of run.internalErrors) problems.push(`internal error in ${e.rule}${e.file ? ` on ${e.file}` : ''}: ${e.message}`);
  if (kind === 'good') {
    for (const f of run.findings) problems.push(`unexpected ${f.id} at ${f.file}:${f.line}: ${f.message}`);
    if (fx.expected.length) problems.push('a good fixture must not carry markers');
  } else {
    if (!fx.expected.length) problems.push('a bad fixture needs at least one marker');
    problems.push(...compareMarks(fx.expected, run.findings));
  }
  return { fixture: fx, run, problems };
}

/** Run `bad.fixed*.gd` against `bad.gd` (or the `.gdshader` pair): the text after the real fixer, and what is still found. */
export function checkFixed(badPath, fixedPath, tiers) {
  const bad = loadFixture(badPath);
  const want = loadFixture(fixedPath);
  const run = fixFiles(bad.files, { tiers });
  const problems = [];
  // A single file is compared with the file of that name; a folder, file by file with every file it holds.
  const pairs = want.isDir
    ? Object.keys(readTree(fixedPath)).map((rel) => ({ rel, want: want.files[rel] }))
    : [{ rel: basename(badPath), want: want.files[basename(fixedPath)], label: basename(fixedPath) }];
  for (const pair of pairs) {
    if (run.after[pair.rel] !== pair.want) problems.push(`the fix produced different text than ${pair.label ?? pair.rel}:\n--- got\n${run.after[pair.rel]}\n--- want\n${pair.want}`);
  }
  if (run.second.files.length) problems.push(`a second run would still change ${run.second.files.map((f) => f.rel).join(', ')}`);
  for (const r of run.first.reverted) problems.push(`the fixer put back ${r.file}: ${r.reason}`);
  const marks = want.isDir ? want.expected : want.expected.map((m) => ({ ...m, file: basename(badPath) }));
  problems.push(...compareMarks(marks, run.leftovers).map((p) => `after the fix: ${p}`));
  return { problems };
}

/** Every fixture under tests/fixtures/rules, grouped by rule id. */
export function discoverRuleFixtures(dir) {
  const out = new Map();
  for (const id of readdirSync(dir).sort()) {
    const ruleDir = join(dir, id);
    if (!statSync(ruleDir).isDirectory()) continue;
    const entries = readdirSync(ruleDir).sort();
    const items = { bad: [], good: [], fixed: [] };
    for (const name of entries) {
      const abs = join(ruleDir, name);
      const fixed = /^(bad[-\w]*)\.(fixed|fixed-review)(\.gd|\.gdshader)?$/.exec(name);
      if (fixed) {
        const dir = statSync(abs).isDirectory();
        items.fixed.push({ name, path: abs, dir, bad: join(ruleDir, `${fixed[1]}${dir ? '' : fixed[3] ?? ''}`), tiers: fixed[2] === 'fixed' ? ['auto'] : ['auto', 'review'] });
        continue;
      }
      const m = /^(bad|good)([-\w]*)(\.gd|\.gdshader)?$/.exec(name);
      if (m) items[m[1]].push({ name, path: abs });
    }
    out.set(id, items);
  }
  return out;
}
