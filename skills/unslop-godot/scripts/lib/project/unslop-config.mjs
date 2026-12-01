// `.unslop.toml` at the project root: the few things a project may want to say once.
//
//   target = "4.3"                 # the Godot version to check against, instead of project.godot
//   strict = false                 # `check` turns on the typed-code warnings
//   hook = "on"                    # "off" stops the agent hook from scanning after an edit
//   ignore = ["S006", "V012", "D*"]
//   paths_exclude = ["addons/**", "prototypes/**", "*.generated.gd"]
//   godot_path = "/opt/godot/Godot_v4.3-stable_linux.x86_64"
//   min_confidence = "medium"      # high, medium, context or judgment
//   fail_on = "error"              # error, warning, advisory or never: what makes `scan` exit 1
//
// It is a small slice of TOML: `key = value` lines, strings, booleans, numbers, and arrays of those
// that may run over several lines. Tables, dates and inline tables are refused with a message.
// A key it does not know is an error, because a misspelled `ignore` that quietly does nothing is
// worse than no file.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseVersion } from '../facts.mjs';
import { idMatches } from '../rules/registry.mjs';
import { nearest } from '../util/distance.mjs';

export const CONFIG_NAME = '.unslop.toml';

const ESCAPES = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };

/** Parse the text into `{ key: { value, line } }`. */
export function parseToml(text) {
  const out = {};
  let i = 0;
  let line = 1;
  const fail = (message, at = line) => { throw new Error(`${CONFIG_NAME} line ${at}: ${message}`); };

  const skipBlank = ({ newlines = false } = {}) => {
    for (;;) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\r') i++;
      else if (c === '#') while (i < text.length && text[i] !== '\n') i++;
      else if (c === '\n' && newlines) { i++; line++; }
      else return;
    }
  };

  const string = () => {
    const quote = text[i++];
    let value = '';
    for (;;) {
      const c = text[i];
      if (c === undefined || c === '\n') fail('a string is not closed');
      i++;
      if (c === quote) return value;
      if (quote === '"' && c === '\\') {
        const next = text[i++];
        if (next === 'u') {
          const hex = text.slice(i, i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('\\u needs four hex digits');
          value += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        } else if (next in ESCAPES) value += ESCAPES[next];
        else fail(`"\\${next ?? ''}" is not an escape that a string can have`);
      } else value += c;
    }
  };

  const value = () => {
    const c = text[i];
    if (c === '"' || c === "'") {
      if (text.startsWith(c.repeat(3), i)) fail('multi-line strings are not supported, use one line');
      return string();
    }
    if (c === '[') {
      i++;
      const items = [];
      for (;;) {
        skipBlank({ newlines: true });
        if (text[i] === ']') { i++; return items; }
        if (i >= text.length) fail('an array is not closed');
        const item = value();
        if (Array.isArray(item)) fail('an array inside an array is not supported');
        items.push(item);
        skipBlank({ newlines: true });
        if (i >= text.length) fail('an array is not closed');
        if (text[i] === ',') i++;
        else if (text[i] !== ']') fail('expected "," or "]" in the array');
      }
    }
    if (c === '{') fail('inline tables are not supported');
    const word = /^[^\s,\]#]+/.exec(text.slice(i))?.[0] ?? '';
    if (word === 'true' || word === 'false') { i += word.length; return word === 'true'; }
    if (/^[+-]?\d[\d_]*$/.test(word)) { i += word.length; return Number(word.replaceAll('_', '')); }
    if (word === '') fail('a value is missing after "="');
    fail(`"${word}" is not a string, a boolean, a number or an array. Put text in quotes.`);
    return null;
  };

  for (;;) {
    skipBlank({ newlines: true });
    if (i >= text.length) return out;
    if (text[i] === '[') fail('tables ("[section]") are not supported, put the keys at the top of the file');
    const start = line;
    let key;
    if (text[i] === '"' || text[i] === "'") key = string();
    else {
      key = /^[A-Za-z0-9_-]+/.exec(text.slice(i))?.[0];
      if (!key) fail(`expected a key, found "${text[i]}"`);
      i += key.length;
    }
    skipBlank();
    if (text[i] !== '=') fail(`expected "=" after ${key}`);
    i++;
    skipBlank();
    if (key in out) fail(`${key} is set twice`);
    const v = value();
    skipBlank();
    if (i < text.length && text[i] !== '\n') fail('expected the end of the line after the value');
    out[key] = { value: v, line: start };
  }
}

const CONFIDENCE = ['high', 'medium', 'context', 'judgment'];
const FAIL_ON = ['error', 'warning', 'advisory', 'never'];

const isText = (v) => typeof v === 'string';
const isList = (v) => Array.isArray(v) && v.every(isText);

/** What each key takes, and a check that says what is wrong with a value that does not fit. */
const KEYS = {
  target: { shape: 'a Godot version in quotes, like "4.3"', ok: (v) => isText(v) && !!parseVersion(v) },
  strict: { shape: 'true or false', ok: (v) => typeof v === 'boolean' },
  hook: { shape: '"on" or "off"', ok: (v) => v === 'on' || v === 'off' },
  ignore: { shape: 'a list of rule ids in quotes, like ["S006", "V*"]', ok: isList },
  paths_exclude: { shape: 'a list of paths in quotes, like ["addons/**", "prototypes/**"]', ok: isList },
  godot_path: { shape: 'a path in quotes', ok: isText },
  min_confidence: { shape: `one of ${CONFIDENCE.map((c) => `"${c}"`).join(', ')}`, ok: (v) => CONFIDENCE.includes(v) },
  fail_on: { shape: `one of ${FAIL_ON.map((c) => `"${c}"`).join(', ')}`, ok: (v) => FAIL_ON.includes(v) },
};

/** A glob as a test on a project-relative path: `**` crosses folders, `*` and `?` stay inside one; no `/` in it means any folder. */
export function globMatcher(pattern) {
  let p = pattern.trim().replace(/^res:\/\//, '').replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (p.endsWith('/')) p += '**';
  if (!p.includes('/')) p = `**/${p}`;
  let source = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*' && p[i + 1] === '*') {
      if (p[i + 2] === '/') { source += '(?:.*/)?'; i += 2; } else { source += '.*'; i += 1; }
    } else if (c === '*') source += '[^/]*';
    else if (c === '?') source += '[^/]';
    else source += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  const re = new RegExp(`^${source}$`);
  return (rel) => re.test(rel);
}

/** Throws when `ignore` names a pattern that no rule has, because a typo there would silence nothing and look like it worked. */
export function checkIgnore(config, rules) {
  for (const pattern of config?.ignore ?? []) {
    if (rules.some((r) => idMatches(pattern, r.id))) continue;
    const maybe = nearest(pattern, rules.map((r) => r.id), { limit: 1 })[0];
    throw new Error(`${CONFIG_NAME} line ${config.ignoreLine}: ignore names "${pattern}", and no rule has that id${maybe ? `. Did you mean "${maybe}"?` : ''}`);
  }
}

/**
 * Read and check `.unslop.toml` in `root`: `{ file, text, target, strict, hook, ignore, pathsExclude,
 * godotPath, minConfidence, failOn, excluded(rel) }`, or null when there is no such file. Throws an
 * Error with the line number when the file does not say what it should.
 */
export function readUnslopConfig(root) {
  const file = join(root, CONFIG_NAME);
  if (!existsSync(file)) return null;
  const raw = parseToml(readFileSync(file, 'utf8'));
  for (const [key, { value, line }] of Object.entries(raw)) {
    const spec = KEYS[key];
    if (!spec) {
      const maybe = nearest(key, Object.keys(KEYS), { limit: 1 })[0];
      throw new Error(`${CONFIG_NAME} line ${line}: "${key}" is not a setting${maybe ? `. Did you mean "${maybe}"?` : `. The settings are ${Object.keys(KEYS).join(', ')}.`}`);
    }
    if (!spec.ok(value)) throw new Error(`${CONFIG_NAME} line ${line}: ${key} takes ${spec.shape}.`);
  }
  const ignore = raw.ignore?.value ?? [];
  const pathsExclude = raw.paths_exclude?.value ?? [];
  const matchers = pathsExclude.map(globMatcher);
  return {
    file,
    target: raw.target?.value ?? null,
    strict: raw.strict?.value ?? null,
    hook: raw.hook?.value ?? 'on',
    ignore,
    ignoreLine: raw.ignore?.line ?? null,
    pathsExclude,
    godotPath: raw.godot_path?.value ?? null,
    minConfidence: raw.min_confidence?.value ?? null,
    failOn: raw.fail_on?.value ?? null,
    excluded: (rel) => matchers.some((m) => m(rel)),
  };
}
