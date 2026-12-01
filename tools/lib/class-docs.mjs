// Read Godot's class reference XML from a checked-out engine tree into plain
// records. Prose is never read or copied; only names, types, flags, deprecation
// notes and signatures.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { descendants, kids, parseXml } from './xml.mjs';

const NOTE_LIMIT = 200;

function note(value) {
  if (value === undefined) return undefined;
  return value.replace(/\s+/g, ' ').trim().slice(0, NOTE_LIMIT);
}

function readParams(el) {
  const params = [];
  for (const p of kids(el, 'param')) {
    const row = [p.attrs.name ?? '', p.attrs.type ?? 'Variant'];
    if (p.attrs.default !== undefined) row.push(p.attrs.default);
    params.push(row);
  }
  return params;
}

function flagsOf(qualifiers) {
  return (qualifiers ?? '').split(/\s+/).filter(Boolean).sort().join(' ');
}

/**
 * Parse one class XML document.
 * Returns the class record, or null when the file has no <class> root.
 */
export function readClass(xmlText, origin) {
  const root = parseXml(xmlText);
  if (!root || root.name !== 'class') return null;
  const rec = {
    name: root.attrs.name,
    inherits: root.attrs.inherits ?? '',
    deprecated: note(root.attrs.deprecated),
    experimental: note(root.attrs.experimental),
    origin,
    methods: new Map(),
    props: new Map(),
    signals: new Map(),
    consts: new Map(),
    annotations: new Map(),
  };
  for (const group of kids(root, 'methods')) {
    for (const m of kids(group, 'method')) {
      const ret = kids(m, 'return')[0];
      rec.methods.set(m.attrs.name, {
        ret: ret ? ret.attrs.type ?? 'Variant' : 'void',
        params: readParams(m),
        flags: flagsOf(m.attrs.qualifiers),
        deprecated: note(m.attrs.deprecated),
        experimental: note(m.attrs.experimental),
      });
    }
  }
  for (const group of kids(root, 'members')) {
    for (const m of kids(group, 'member')) {
      rec.props.set(m.attrs.name, {
        type: m.attrs.type ?? 'Variant',
        setter: m.attrs.setter ?? '',
        getter: m.attrs.getter ?? '',
        enumName: m.attrs.enum ?? '',
        deprecated: note(m.attrs.deprecated),
        experimental: note(m.attrs.experimental),
      });
    }
  }
  for (const group of kids(root, 'signals')) {
    for (const s of kids(group, 'signal')) {
      rec.signals.set(s.attrs.name, {
        params: readParams(s),
        deprecated: note(s.attrs.deprecated),
        experimental: note(s.attrs.experimental),
      });
    }
  }
  for (const group of kids(root, 'constants')) {
    for (const c of kids(group, 'constant')) {
      rec.consts.set(c.attrs.name, {
        value: c.attrs.value ?? '',
        enumName: c.attrs.enum ?? '',
        deprecated: note(c.attrs.deprecated),
        experimental: note(c.attrs.experimental),
      });
    }
  }
  for (const group of kids(root, 'annotations')) {
    for (const a of kids(group, 'annotation')) {
      rec.annotations.set(a.attrs.name, {
        params: readParams(a),
        flags: flagsOf(a.attrs.qualifiers),
        deprecated: note(a.attrs.deprecated),
      });
    }
  }
  // The research prototype's symbol counting (spec Appendix B.2) walks the
  // whole tree for these five tags, so keep a copy of what it would have seen.
  rec.compat = { symbols: [], deprecated: [] };
  for (const [tag] of [['method'], ['member'], ['signal'], ['constant'], ['annotation']]) {
    for (const el of descendants(root, tag)) {
      const sym = `${rec.name}.${el.attrs.name}`;
      rec.compat.symbols.push(sym);
      if (el.attrs.deprecated !== undefined) rec.compat.deprecated.push(sym);
    }
  }
  if (root.attrs.deprecated !== undefined) rec.compat.deprecated.push(rec.name);
  return rec;
}

/**
 * Read every class document from the doc folders of a checkout.
 * `dirs` is EngineSource.docDirs(); `root` the checkout folder.
 */
export function readAllClasses(root, dirs) {
  const classes = new Map();
  const problems = [];
  for (const { rel, origin } of dirs) {
    const abs = join(root, rel);
    for (const file of readdirSync(abs).sort()) {
      if (!file.endsWith('.xml')) continue;
      try {
        const rec = readClass(readFileSync(join(abs, file), 'utf8'), origin);
        if (!rec) continue;
        if (classes.has(rec.name)) problems.push(`duplicate class ${rec.name} in ${rel}/${file}`);
        classes.set(rec.name, rec);
      } catch (err) {
        problems.push(`${rel}/${file}: ${err.message}`);
      }
    }
  }
  return { classes, problems };
}

/**
 * Symbol and deprecation counts the way the spec's prototype computed them:
 * classes plus members of the five kinds, from doc/classes and modules only.
 */
export function compatCounts(classes) {
  const symbols = new Set();
  const deprecated = new Set();
  for (const rec of classes.values()) {
    if (rec.origin.startsWith('platform/')) continue;
    symbols.add(rec.name);
    for (const s of rec.compat.symbols) symbols.add(s);
    for (const d of rec.compat.deprecated) deprecated.add(d);
  }
  return { symbols: symbols.size, deprecated: deprecated.size };
}
