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

/**
 * Parse a Godot config file.
 * Returns { top, sections } where each is a Map of key -> { raw, line }.
 */
export function parseConfig(text) {
  const top = new Map();
  const sections = new Map();
  let current = top;
  let currentName = '';
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(';')) continue;
    const sec = /^\[([^\]]+)\]\s*$/.exec(trimmed);
    if (sec) {
      currentName = sec[1];
      if (!sections.has(currentName)) sections.set(currentName, new Map());
      current = sections.get(currentName);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let raw = line.slice(eq + 1).trim();
    const startLine = i + 1;
    while (!balanced(raw) && i + 1 < lines.length) {
      i++;
      raw += `\n${lines[i].replace(/\r$/, '')}`;
    }
    current.set(key, { raw, line: startLine });
  }
  return { top, sections };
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
    cfg, configVersion, features, version, name, mainScene, autoloads, editorPlugins, inputActions, layerNames, usesCSharp,
    renderer: unquote(setting('rendering', 'renderer/rendering_method') ?? '') ?? features.find((f) => /^(Forward Plus|Mobile|GL Compatibility)$/.test(f)) ?? null,
    setting,
    isGodot3: configVersion === 4 || (configVersion !== null && configVersion < 5),
  };
}
