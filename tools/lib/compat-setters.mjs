// Names a class still accepts when a script sets or reads them by name, for projects made before
// the property was renamed. In the engine source each class that does this has a `_set` override
// of its own (and sometimes a `_get`), behind the switch that builds without the deprecated parts:
//
//   #ifndef DISABLE_DEPRECATED
//   // Kept for compatibility from 3.x to 4.0.
//   bool StandardMaterial3D::_set(const StringName &p_name, const Variant &p_value) {
//     if (p_name == "flags_unshaded") { ... return true; }
//     static const Pair<const char *, const char *> remaps[] = { { "flags_fixed_size", "fixed_size" }, ... };
//
// The names are what the function compares `p_name` with, and the first word of each pair in a table
// of renames. `material.flags_unshaded = true` therefore works in Godot 4, and a rule that says "Godot
// 4 does not have it" is wrong. The class reference does not list these names, so only the source
// says which ones the engine takes, and whether a script can also read them (only a class with a
// `_get` of its own lets it: `shape.extents` reads, `material.flags_unshaded` does not).

const FUNCTION = /\bbool\s+(\w+)::_(set|get)\s*\(\s*const StringName\s*&\s*(\w+)\s*,/g;
const DIRECTIVE = /^[ \t]*#[ \t]*(if|ifdef|ifndef|elif|else|endif)\b(.*)$/;
const NAME = '[A-Za-z_][A-Za-z0-9_]*(?:/[A-Za-z0-9_]+)*';
const PAIR = new RegExp(`\\{\\s*"(${NAME})"\\s*,\\s*"(${NAME})"\\s*\\}`, 'g');

/** `[start, end)` offsets of the text that is built only when deprecated code is: between `#ifndef DISABLE_DEPRECATED` and its `#else` or `#endif`. */
function deprecatedRanges(text) {
  const ranges = [];
  const open = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    const m = DIRECTIVE.exec(line);
    if (m) {
      const [, kind, rest] = m;
      if (kind === 'if' || kind === 'ifdef' || kind === 'ifndef') {
        const negated = kind === 'ifndef' || (kind === 'if' && /^\s*!/.test(rest));
        open.push({ guard: negated && rest.includes('DISABLE_DEPRECATED'), start: offset + line.length + 1, closed: false });
      } else if (kind === 'else' || kind === 'elif') {
        const top = open[open.length - 1];
        if (top?.guard && !top.closed) {
          ranges.push([top.start, offset]);
          top.closed = true;
        }
      } else {
        const top = open.pop();
        if (top?.guard && !top.closed) ranges.push([top.start, offset]);
      }
    }
    offset += line.length + 1;
  }
  return ranges;
}

/** The text between the brace at `open` and its partner, skipping strings, characters and comments. */
function bodyFrom(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/**
 * `{ Class: { name: { set, get, to } } }` for one source file: each name a class's compatibility
 * `_set` takes (`set`), each name its `_get` gives back (`get`), and the name a table of renames
 * forwards it to (`to`, otherwise null).
 */
export function parseSetters(text) {
  const out = {};
  if (!text.includes('DISABLE_DEPRECATED') || !/::_(?:set|get)\b/.test(text)) return out;
  const guarded = deprecatedRanges(text);
  if (!guarded.length) return out;
  for (const head of text.matchAll(FUNCTION)) {
    if (!guarded.some(([start, end]) => head.index >= start && head.index < end)) continue;
    const [whole, cls, which, param] = head;
    const from = head.index + whole.length;
    const open = text.indexOf('{', from);
    const stop = text.indexOf(';', from);
    if (open === -1 || (stop !== -1 && stop < open)) continue; // a declaration, not a definition
    const body = bodyFrom(text, open);
    const names = (out[cls] ??= {});
    const entry = (name) => (names[name] ??= { set: false, get: false, to: null });
    const compare = new RegExp(`\\b${param}\\s*==\\s*(?:SNAME\\()?"(${NAME})"`, 'g');
    for (const m of body.matchAll(compare)) entry(m[1])[which] = true;
    if (which === 'set') {
      for (const m of body.matchAll(PAIR)) {
        const pair = entry(m[1]);
        pair.set = true;
        if (m[2] !== m[1]) pair.to = m[2];
      }
    }
  }
  for (const cls of Object.keys(out)) if (!Object.keys(out[cls]).length) delete out[cls];
  return out;
}
