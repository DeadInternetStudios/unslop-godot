// Reader for Godot's INI-like text files: project.godot, export_presets.cfg,
// override.cfg and the [section] header of .tscn/.tres files.
//
// Values are kept as raw text and decoded on demand, because they use the
// Variant text syntax (PackedStringArray("4.2"), Object(InputEventKey, ...),
// Vector2(1, 2), multi-line dictionaries). A value runs until its brackets and
// quotes balance, so multi-line input actions come out whole.

/** Split a raw value into top-level items of a call such as PackedStringArray("a", "b"). */
export function splitArgs(inner) {
  const out = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) {
      out.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = inner.slice(start).trim();
  if (last) out.push(last);
  return out;
}

export function unquote(raw) {
  const m = /^"((?:[^"\\]|\\.)*)"$/s.exec(raw.trim());
  if (!m) return null;
  return m[1].replace(/\\(["\\nrt])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' }[c] ?? c));
}

/** True when brackets and quotes balance: a value may continue on the next line until they do. */
export function balanced(text) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
  }
  return depth <= 0 && quote === null;
}

// A line of a merge conflict that was committed with its markers.
const CONFLICT = /^(?:<{7}|={7}|>{7})(?:\s|$)/;
// What stops Godot from loading the file at all. A `line` does not: see below.
const REFUSED = new Set(['binary', 'conflict', 'section', 'open']);

/**
 * Parse a Godot config file.
 * Returns { top, sections, problems, refusal }. `top` and each section are a Map of key -> { raw, line }.
 * `problems` lists what is wrong with the file, first the file that is no text, then the rest by line:
 * { line, kind, text } with `kind` one of `binary` (a NUL character: a file saved as UTF-16 looks like this), `conflict`
 * (a merge-conflict marker), `section` (a `[` that is never closed), `open` (a value whose brackets or quotes never close,
 * so the file ends inside it; `text` is the key) and `line` (neither a section nor key=value). `refusal` is the first
 * problem that stops Godot from loading the file, or null. A `line` is no refusal: Godot reads its characters together with
 * the name of the next setting, so the next setting is lost and nothing is said. This reader does the same, so the
 * settings it returns are the settings the engine ends up with.
 */
export function parseConfig(text) {
  const top = new Map();
  const sections = new Map();
  const problems = [];
  let current = top;
  let currentName = '';
  let junk = ''; // the characters of lines with no `=`, which the engine puts in front of the next setting's name
  const lines = text.split('\n');
  const nul = text.indexOf('\u0000');
  if (nul !== -1) problems.push({ line: text.slice(0, nul).split('\n').length, kind: 'binary', text: '' });
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(';')) continue;
    if (CONFLICT.test(trimmed)) {
      problems.push({ line: i + 1, kind: 'conflict', text: trimmed.slice(0, 40) });
      continue;
    }
    const sec = /^\[([^\]]+)\]\s*(?:;.*)?$/.exec(trimmed);
    if (sec && junk) {
      junk += trimmed.replace(/\s+/g, ''); // the engine reads a header after a stray line as more of that line
      continue;
    }
    if (sec) {
      currentName = sec[1];
      if (!sections.has(currentName)) sections.set(currentName, new Map());
      current = sections.get(currentName);
      continue;
    }
    if (trimmed.startsWith('[')) {
      problems.push({ line: i + 1, kind: 'section', text: trimmed.slice(0, 60) });
      continue;
    }
    const eq = line.indexOf('=');
    if (eq <= 0) {
      problems.push({ line: i + 1, kind: 'line', text: trimmed.slice(0, 60) });
      junk += trimmed.replace(/\s+/g, '');
      continue;
    }
    const key = junk + line.slice(0, eq).trim();
    junk = '';
    let raw = line.slice(eq + 1).trim();
    const startLine = i + 1;
    while (!balanced(raw) && i + 1 < lines.length) {
      i++;
      raw += `\n${lines[i].replace(/\r$/, '')}`;
    }
    if (!balanced(raw)) problems.push({ line: startLine, kind: 'open', text: key });
    current.set(key, { raw, line: startLine });
  }
  problems.sort((a, b) => (a.kind === 'binary' ? -1 : 0) - (b.kind === 'binary' ? -1 : 0) || a.line - b.line);
  return { top, sections, problems, refusal: problems.find((p) => REFUSED.has(p.kind)) ?? null };
}

const get = (cfg, section, key) => (section ? cfg.sections.get(section) : cfg.top)?.get(key)?.raw;

/**
 * Read what the checker needs from project.godot.
 * `version` is the engine version the project says it targets, e.g. "4.2".
 */
export function readProject(text) {
  const cfg = parseConfig(text);
  const configVersion = Number.parseInt(get(cfg, '', 'config_version') ?? '', 10) || null;
  const featuresRaw = get(cfg, 'application', 'config/features') ?? '';
  const features = [...featuresRaw.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  const version = features.find((f) => /^\d+\.\d+(\.\d+)?$/.test(f)) ?? null;

  const autoloads = new Map();
  for (const [name, { raw, line }] of cfg.sections.get('autoload') ?? []) {
    const v = unquote(raw);
    if (v) autoloads.set(name, { path: v.replace(/^\*/, ''), singleton: v.startsWith('*'), line });
  }

  // `[editor_plugins] enabled=PackedStringArray("res://addons/gut/plugin.cfg", ...)`: the plugins the project turns on.
  const editorPlugins = [];
  const enabled = cfg.sections.get('editor_plugins')?.get('enabled');
  for (const m of enabled?.raw.matchAll(/"([^"]+)"/g) ?? []) editorPlugins.push({ path: m[1], line: enabled.line });

  const inputActions = new Map();
  for (const [name, { raw, line }] of cfg.sections.get('input') ?? []) {
    const events = [...raw.matchAll(/Object\((InputEvent\w+)/g)].map((m) => m[1]);
    const deadzone = /"deadzone":\s*([0-9.]+)/.exec(raw)?.[1];
    inputActions.set(name, { line, events, raw, deadzone: deadzone === undefined ? null : Number(deadzone) });
  }

  const layerNames = {};
  for (const [key, { raw }] of cfg.sections.get('layer_names') ?? []) layerNames[key] = unquote(raw) ?? raw;

  const setting = (section, key) => get(cfg, section, key);
  const mainScene = unquote(setting('application', 'run/main_scene') ?? '') ?? null;
  const name = unquote(setting('application', 'config/name') ?? '') ?? null;
  const usesCSharp = cfg.sections.has('dotnet') || features.includes('C#') || cfg.sections.has('mono');

  return {
    // A file Godot refuses supplies no version: one side of a merge conflict can name
    // 4.2 and the other 4.4, and whichever the reader happens to keep last is not the
    // project's version. The settings below are still read, as the scan's own P005
    // finding says they may be wrong; the version is not guessed from them.
    cfg, problems: cfg.problems, refusal: cfg.refusal, configVersion: cfg.refusal ? null : configVersion, features: cfg.refusal ? [] : features, version: cfg.refusal ? null : version, name, mainScene, autoloads, editorPlugins, inputActions, layerNames, usesCSharp,
    renderer: unquote(setting('rendering', 'renderer/rendering_method') ?? '') ?? features.find((f) => /^(Forward Plus|Mobile|GL Compatibility)$/.test(f)) ?? null,
    setting,
    // A file Godot refuses says nothing about the version: a merge conflict can put
    // config_version=4 on one side of a Godot 4 project, and reading it as Godot 3
    // would refuse the engine check on a project that only needs its markers removed.
    isGodot3: !cfg.refusal && (configVersion === 4 || (configVersion !== null && configVersion < 5)),
  };
}
