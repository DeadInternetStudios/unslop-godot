// Turn what Godot printed into what it means.
//
// parseLog (log.mjs) splits the text into messages and says where each happened. For each message the
// catalog (catalog.mjs) says what it means, why it usually happens and what to change. The facts say
// whether a class has a function or property, and so which rule of the scan fits the message
// (engine/messages.mjs). The project, when there is one, gives the line of the script that the message
// names, and the names the script declares.
//
// Nothing here runs Godot, writes a file or needs a project.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join, normalize, sep } from 'node:path';
import { classifyMessage, mayNameLineEarly, ruleForMember, ruleForName } from '../engine/messages.mjs';
import { lookup } from '../lookup.mjs';
import { getRule } from '../rules/registry.mjs';
import '../rules/index.mjs';
import { nearest } from '../util/distance.mjs';
import { CATALOG, GODOT3_WORDS } from './catalog.mjs';
import { parseLog } from './log.mjs';

const PARSE_PREFIX = /^(?:Parse|Compile) Error:\s*/;
const SKIP_DIRS = new Set(['.git', '.godot', '.unslop', 'node_modules', '.import']);
const MAX_FILES = 50000;
const MAX_SOURCE_BYTES = 2_000_000;
/** How many messages back a result may look for its cause. */
const LOOK_BACK = 4;

/** Words in a template are {name}. A name that nothing gave stays empty. */
function fill(text, fields) {
  return text.replace(/\{(\w+)\}/g, (_, name) => fields[name] ?? '');
}

/** The lines of a catalog list that apply to these fields, with their names filled in. */
function lines(list, fields) {
  const out = [];
  for (const item of list ?? []) {
    const entry = typeof item === 'string' ? { text: item } : item;
    if (entry.if && !fields[entry.if]) continue;
    if (entry.unless && fields[entry.unless]) continue;
    out.push(fill(entry.text, fields));
  }
  return out;
}

/** The named parts of a message, plus what the catalog's sentences need beyond them. */
export function derive(groups) {
  const f = {};
  for (const [k, v] of Object.entries(groups ?? {})) if (v !== undefined) f[k] = v;
  if (f.base !== undefined) f.isSelf = f.base === 'self' ? 'yes' : '';
  if (f.base === 'self') {
    f.baseClass = '';
    f.baseScript = '';
    f.engineClass = '';
    f.object = 'this script and the class it extends';
  } else if (f.base === 'GDScriptNativeClass') {
    f.baseClass = '';
    f.baseScript = '';
    f.engineClass = '';
    f.object = 'the engine class it was called on (Godot does not say which)';
  } else if (/^res:\/\//.test(f.base ?? '')) {
    f.baseClass = '';
    f.baseScript = f.base;
    f.engineClass = '';
    f.object = `the script \`${f.base}\``;
  } else if (f.base) {
    const m = /^([A-Za-z_]\w*)(?: \(([^)]+)\))?$/.exec(f.base);
    f.baseClass = m ? m[1] : '';
    f.baseScript = m?.[2] ?? '';
    f.engineClass = f.baseScript ? '' : f.baseClass;
    f.object = f.baseScript ? `the script \`${f.baseScript}\` (on a \`${f.baseClass}\`)` : f.baseClass ? `the class \`${f.baseClass}\`` : `\`${f.base}\``;
  }
  if (f.callable) f.handler = f.callable.split('::').pop();
  if (f.method) f.reached = ` It stopped at the call to \`${f.method}()\`.`;
  else if (f.property) f.reached = ` It stopped at \`.${f.property}\`.`;
  else if (f.op) f.reached = ` It stopped at the operator \`${f.op}\`.`;
  else f.reached = '';
  if (f.from !== undefined && f.path !== undefined) f.detached = f.from && !f.from.startsWith('/') ? 'yes' : '';
  return f;
}

/** What the catalog says a message is: the kind and the named parts of the text, or null. */
function match(message) {
  for (const kind of CATALOG) {
    for (const re of kind.re) {
      const m = re.exec(message);
      if (m) return { kind, groups: m.groups ?? {} };
    }
  }
  return null;
}

/** Find a project file by the name a message gives: `res://a/b.gd`, `a/b.gd`, or `b.gd`. */
class Sources {
  constructor(root) {
    this.root = root ? normalize(root) : null;
    this.byBase = null;
    this.cache = new Map();
  }

  index() {
    if (this.byBase) return this.byBase;
    this.byBase = new Map();
    if (!this.root) return this.byBase;
    let seen = 0;
    const walk = (dir) => {
      let list;
      try {
        list = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of list) {
        if (seen++ > MAX_FILES) return;
        if (e.isDirectory()) {
          if (!SKIP_DIRS.has(e.name)) walk(join(dir, e.name));
        } else {
          const all = this.byBase.get(e.name) ?? [];
          all.push(join(dir, e.name));
          this.byBase.set(e.name, all);
        }
      }
    };
    walk(this.root);
    return this.byBase;
  }

  path(file) {
    if (!this.root || !file) return null;
    if (/^user:\/\//.test(file)) return null;
    const rel = file.replace(/^res:\/\//, '');
    const direct = normalize(join(this.root, rel));
    if (direct.startsWith(this.root + sep) && existsSync(direct) && statSync(direct).isFile()) return this.inside(direct);
    const hits = this.index().get(basename(rel)) ?? [];
    const tail = normalize(rel);
    const narrowed = hits.filter((h) => h.endsWith(sep + tail) || tail === basename(rel));
    return narrowed.length === 1 ? this.inside(narrowed[0]) : null;
  }

  /** The path, unless it is a link that leads out of the project. */
  inside(path) {
    try {
      const real = realpathSync(path);
      const root = realpathSync(this.root);
      return real.startsWith(root + sep) ? path : null;
    } catch {
      return null;
    }
  }

  text(file) {
    const path = this.path(file);
    if (!path) return null;
    if (!this.cache.has(path)) {
      let text = null;
      try {
        if (statSync(path).size <= MAX_SOURCE_BYTES) text = readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
      } catch { /* unreadable: no source line */ }
      this.cache.set(path, text);
    }
    return this.cache.get(path);
  }

  line(where) {
    if (!where?.file || !where.line) return null;
    const text = this.text(where.file);
    if (text == null) return null;
    const line = text.split('\n')[where.line - 1];
    return line === undefined ? null : line.trim().slice(0, 240) || null;
  }

  /** What a script declares itself, anywhere in it: functions, variables, constants, signals. Name to the first line. */
  members(file) {
    const text = this.text(file);
    if (text == null) return null;
    const names = new Map();
    text.split('\n').forEach((line, i) => {
      const m = /^[ \t]*(?:@export\w*(?:\([^)]*\))?[ \t]+|@onready[ \t]+|static[ \t]+)*(?:func|var|const|signal|enum)[ \t]+(\w+)/.exec(line);
      if (m && !names.has(m[1])) names.set(m[1], i + 1);
    });
    return names;
  }

  /** What the script extends, as written: `Node2D`, or a path in quotes without them. */
  extendsOf(file) {
    const text = this.text(file);
    if (text == null) return null;
    const m = /^[ \t]*(?:class_name[ \t]+\w+[ \t]+)?extends[ \t]+("[^"]+"|[\w.]+)/m.exec(text);
    return m ? m[1].replace(/"/g, '') : null;
  }

  /** Where `class_name <name>` is declared in the project, or null. Reads each script once, when first asked. */
  classDeclared(name) {
    if (!this.root) return null;
    if (!this.classes) {
      this.classes = new Map();
      for (const [base, paths] of this.index()) {
        if (!base.endsWith('.gd')) continue;
        for (const path of paths) {
          const text = this.text(`res://${path.slice(this.root.length + 1).split(sep).join('/')}`);
          const m = text == null ? null : /^[ \t]*class_name[ \t]+(\w+)/m.exec(text.slice(0, 20000));
          if (m && !this.classes.has(m[1])) this.classes.set(m[1], { file: `res://${path.slice(this.root.length + 1).split(sep).join('/')}`, line: text.slice(0, text.indexOf(m[0])).split('\n').length });
        }
      }
    }
    return this.classes.get(name) ?? null;
  }

  /**
   * Files of the project that a path that is not there may have meant: the same name elsewhere, or the
   * same letters in other capitals. The capitals count even where the disk does not tell them apart.
   */
  near(file) {
    if (!this.root || !/^res:\/\//.test(file)) return { exists: false, sameName: [], otherCapitals: [] };
    const name = basename(file);
    const res = (path) => `res://${path.slice(this.root.length + 1).split(sep).join('/')}`;
    const here = (this.index().get(name) ?? []).map(res);
    if (here.includes(file)) return { exists: true, sameName: [], otherCapitals: [] };
    const sameName = here.slice(0, 3);
    const otherCapitals = [];
    for (const [base, paths] of this.index()) {
      if (base !== name && base.toLowerCase() === name.toLowerCase()) otherCapitals.push(...paths.map(res));
      if (otherCapitals.length >= 3) break;
    }
    return { exists: false, sameName, otherCapitals: otherCapitals.slice(0, 3) };
  }
}

/** What the facts and the project add to a message about a member that is not there. */
const quoted = (names) => names.map((n) => `\`${n}\``).join(', ');
const orList = (names) => {
  const all = quoted(names);
  const at = all.lastIndexOf(', ');
  return at < 0 ? all : `${all.slice(0, at)} or ${all.slice(at + 2)}`;
};

function memberAdvice(f, ctx) {
  const name = f.method ?? f.property ?? f.signal;
  const out = { notes: [], rules: [] };
  if (!name) return out;
  // A script of the project: named as a script, or as the class its `class_name` makes.
  const custom = f.baseClass && !f.baseScript && !ctx.facts?.hasClass(f.baseClass) ? ctx.sources.classDeclared(f.baseClass) : null;
  if (f.baseScript || custom) {
    const file = f.baseScript || custom.file;
    const label = f.baseScript ? `\`${f.baseScript}\`` : `\`${custom.file}\` (\`class_name ${f.baseClass}\`)`;
    const members = ctx.sources.members(file);
    if (members) {
      if (members.has(name)) out.notes.push(`${label} does declare \`${name}\` at line ${members.get(name)}, so the object is probably not an instance of that script, or the name is inside a nested class.`);
      else {
        const close = nearest(name, [...members.keys()], { limit: 3 });
        out.notes.push(`${label} itself declares no \`${name}\`.${close.length ? ` Did you mean ${orList(close)}?` : ''}`);
      }
    }
    if (ctx.facts) {
      const r = lookup(name, { facts: ctx.facts });
      if (r.kind === 'godot3') {
        out.notes.push(r.sentence);
        out.rules.push(ruleForName(name, ctx.facts));
      }
    }
    return out;
  }
  if (!ctx.facts) return out;
  const cls = f.baseClass;
  if (cls && ctx.facts.hasClass(cls)) {
    const h = ctx.facts.history(`${cls}.${name}`);
    if (h.known && h.presentAtTarget) {
      // The engine says it is not there and the facts say it is: the engine is not the project's version.
      out.notes.push(`Godot ${ctx.facts.target.label} has \`${cls}.${name}\`, so the engine that printed this message is older than that, or it is not the one the project asks for. \`unslop-godot version\` says which Godot the project asks for.`);
    } else {
      out.notes.push(lookup(`${cls}.${name}`, { facts: ctx.facts }).sentence);
      out.rules.push(ruleForMember(cls, name, ctx.facts));
    }
  } else if (cls) {
    const r = lookup(name, { facts: ctx.facts });
    if (r.kind === 'godot3') {
      out.notes.push(r.sentence);
      out.rules.push(ruleForName(name, ctx.facts));
    }
  }
  return out;
}

/** What the facts and the script say about a function that Godot did not find where it was called. */
function functionAdvice(f, ctx, where) {
  if (f.baseClass || f.baseScript) return memberAdvice(f, ctx);
  const name = f.method;
  const out = { notes: [], rules: [], fix: [] };
  if (!name) return out;
  const members = f.isSelf && where?.file ? ctx.sources.members(where.file) : null;
  const here = members?.get(name);
  if (here) {
    out.notes.push(`This script declares \`${name}\` at line ${here}. If that is a \`var\` or a \`const\`, \`${name}()\` is the wrong way to use it. If it is a \`func\`, the call may sit in a \`static\` function or an inner class that cannot see it.`);
    return out;
  }
  if (members) {
    const close = nearest(name, [...members.keys()], { limit: 3 });
    if (close.length) out.notes.push(`This script declares ${orList(close)}. Is that what you meant?`);
  }
  if (!ctx.facts) return out;
  const r = lookup(name, { facts: ctx.facts });
  const parent = f.isSelf && where?.file ? ctx.sources.extendsOf(where.file) : null;
  if (r.kind === 'godot3') {
    out.notes.push(r.sentence);
  } else if (r.found && r.classes?.length) {
    const some = [...r.classes].sort().slice(0, 4);
    out.notes.push(`\`${name}\` is a member of ${quoted(some)}${r.classes.length > some.length ? ' and others' : ''}.${parent ? ` This script extends \`${parent}\`, and neither it nor the classes above it have it.` : ''}`);
    const dimension = /(?:2D|3D)$/.exec(parent ?? '')?.[0];
    const owner = (dimension && some.find((c) => c.endsWith(dimension))) || some[0];
    out.fix.push(parent && ctx.facts.hasClass(parent)
      ? `\`${name}()\` belongs to \`${owner}\`. If this node should be one, change \`extends ${parent}\` to \`extends ${owner}\` and give the node in the scene that type. If another node has it, call it on that node.`
      : `\`${name}()\` belongs to ${quoted(some)}. If this node should be one, make the script extend that class and give the node in the scene that type. If another node has it, call it on that node.`);
  } else if (!members || !out.notes.length) {
    out.notes.push(r.sentence);
  }
  out.rules.push(ruleForName(name, ctx.facts));
  return out;
}

/** What the facts and the script say about a name that Godot did not find: a variable, a class, a type. */
function nameAdvice(f, ctx, where) {
  const name = f.name;
  const out = { notes: [], rules: [] };
  if (!name) return out;
  const members = where?.file ? ctx.sources.members(where.file) : null;
  const declared = members?.get(name);
  const cls = ctx.sources.classDeclared(name);
  if (declared) {
    out.notes.push(`This script declares \`${name}\` at line ${declared}, but not where line ${where.line} can see it. A variable made inside a function or a block (\`if\`, \`for\`, \`while\`) lives only there.`);
    return out;
  }
  if (cls) {
    out.notes.push(`\`class_name ${name}\` is declared in \`${cls.file}\` at line ${cls.line}. Godot only knows the class once that script loads without an error and the editor has read the project's class list.`);
    return out;
  }
  const close = members ? nearest(name, [...members.keys()], { limit: 3 }) : [];
  if (close.length) out.notes.push(`This script declares ${orList(close)}. Is that what you meant?`);
  if (!ctx.facts) return out;
  const r = lookup(name, { facts: ctx.facts });
  if (r.found || r.kind === 'godot3' || !close.length) out.notes.push(r.sentence);
  // The scan flags a name that Godot has nowhere. A class or a global that Godot has, and cannot reach from here, is not that.
  const rule = ruleForName(name, ctx.facts, { type: !!f.isType });
  if (!(rule === 'A001' && (r.kind === 'class' || r.kind === 'global'))) out.rules.push(rule);
  return out;
}

/** Whether the file a message names is in the project, and what it may have been taken for. */
function fileAdvice(f, ctx) {
  const out = { notes: [], rules: null };
  if (!f.path || !ctx.sources.root || !/^res:\/\//.test(f.path)) return out;
  const near = ctx.sources.near(f.path);
  if (near.exists) return out;
  if (near.sameName.length) out.notes.push(`There is no \`${f.path}\` in this project. A file with that name is at ${orList(near.sameName)}, so the path in the code may be out of date.`);
  else if (near.otherCapitals.length) out.notes.push(`There is no \`${f.path}\` in this project, and ${orList(near.otherCapitals)} differs only in capitals. Windows and macOS accept that and Linux does not, nor does an exported game.`);
  else out.notes.push(`There is no \`${f.path}\` in this project.`);
  return out;
}

const ADVISERS = { method: memberAdvice, property: memberAdvice, signal: memberAdvice, function: functionAdvice, name: nameAdvice, file: fileAdvice };

/** A word of Godot 3 on the line: first (`export var x`), or anywhere when `anywhere` (`var x = 1 setget f`). */
function godot3Word(source, anywhere) {
  if (!source) return null;
  const first = /^(\w+)/.exec(source)?.[1];
  if (first && GODOT3_WORDS.has(first)) return { word: first, first: true };
  if (anywhere) for (const w of GODOT3_WORDS) if (new RegExp(`\\b${w}\\b`).test(source)) return { word: w, first: false };
  return null;
}

function describe(entry, ctx, seen) {
  const message = entry.message.replace(PARSE_PREFIX, '');
  const found = match(message);
  if (!found) return null;
  const { kind } = found;
  const where = entry.where;
  const source = ctx.sources.line(where);
  const follows = followsOf(kind, seen);
  const f = derive(found.groups);
  f.follows = follows ? 'yes' : '';
  if (kind.type) f.isType = 'yes';
  const spec = {
    id: kind.id,
    title: kind.title,
    evidence: kind.evidence ?? 'run',
    means: fill(kind.means, f),
    cause: lines(kind.cause, f),
    fix: lines(kind.fix, f),
    rules: [...kind.rules],
    fields: f,
    notes: [],
    kind,
  };
  // What the facts and the project add. The adviser of a kind that has one says which rule fits, or
  // that none does; the rest are told by what the check's own table says about the text.
  let judged = false;
  if (kind.lookup) {
    const advice = ADVISERS[kind.lookup](f, ctx, where);
    spec.notes.push(...advice.notes);
    if (advice.fix?.length) spec.fix = [...advice.fix, ...spec.fix];
    if (ctx.facts && advice.rules) {
      spec.rules = advice.rules;
      judged = true;
    }
  }
  if (!judged) {
    const c = classifyMessage(message, { facts: ctx.facts });
    if (c.rule) spec.rules.push(c.rule);
  }
  if (kind.scanLine) {
    const word = godot3Word(source, kind.id === 'unexpected-after-statement');
    if (word) {
      spec.notes.push(`The line ${word.first ? 'starts with' : 'has'} \`${word.word}\`: that is Godot 3 syntax.`);
      spec.rules.push('V002');
    }
  }
  if (mayNameLineEarly(message)) spec.notes.push('Godot 4.4 and 4.6 can name the last line with code above the faulty one. Look at the lines below the one named too.');
  spec.rules = [...new Set(spec.rules.filter(Boolean))].filter((id) => getRule(id)).map((id) => ({ id, title: getRule(id).title }));
  spec.where = where;
  spec.source = source;
  spec.follows = follows;
  return spec;
}

/**
 * What text from Godot means.
 *
 * @param {string} text   what Godot printed, or one message
 * @param {object} options
 * @param options.facts   the facts for the project's Godot version (answers whether a class has a member)
 * @param options.root    the project folder: names the line of the script a message points at
 * @returns {{ messages: object[], unmatched: object[], ignored: number, entries: number }}
 *   `messages` are the kinds it knows, in the order they first appeared, each with a `count`;
 *   `unmatched` are lines that look like messages and that it does not know; `ignored` counts lines
 *   that are neither (a banner, a print).
 */
export function decodeText(text, { facts = null, root = null } = {}) {
  const entries = parseLog(text);
  const logLike = entries.some((e) => e.kind !== 'text');
  const ctx = { facts, sources: new Sources(root) };
  const groups = new Map();
  const seen = [];
  const unmatched = new Map();
  let ignored = 0;
  for (const entry of entries) {
    const spec = describe(entry, ctx, seen);
    if (!spec) {
      if (entry.kind === 'text' && logLike) {
        ignored += 1;
        continue;
      }
      const prior = unmatched.get(entry.message);
      if (prior) prior.count += 1;
      else unmatched.set(entry.message, { message: entry.message, level: entry.kind, count: 1, line: entry.line, where: entry.where });
      continue;
    }
    const key = [spec.id, entry.message, spec.where?.file ?? '', spec.where?.line ?? ''].join('\u0000');
    let group = groups.get(key);
    if (group) {
      group.count += 1;
    } else {
      group = {
        kind: spec.id,
        title: spec.title,
        evidence: spec.evidence,
        level: entry.kind,
        message: entry.message,
        count: 1,
        line: entry.line,
        where: spec.where,
        code: spec.source,
        means: spec.means,
        cause: spec.cause,
        fix: spec.fix,
        notes: spec.notes,
        rules: spec.rules,
        follows: spec.follows,
      };
      groups.set(key, group);
      group.number = groups.size;
    }
    seen.push({ kind: spec.id, number: group.number, level: entry.kind });
  }
  const messages = [...groups.values()].map(({ number, ...rest }) => rest);
  return { messages, unmatched: [...unmatched.values()], ignored, entries: entries.length };
}

/** Is this message a result of one a few messages above it? Names that one's number among the messages. */
function followsOf(kind, seen) {
  if (!kind) return null;
  const back = seen.slice(-LOOK_BACK).reverse();
  const cause = back.find((b) => (kind.after ?? []).includes(b.kind)) ?? (kind.consequence ? back.find((b) => b.level === 'script-error') : null);
  return cause ? { kind: cause.kind, message: cause.number } : null;
}
