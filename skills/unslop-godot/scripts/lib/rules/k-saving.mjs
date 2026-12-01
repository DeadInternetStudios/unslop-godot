// K007: a game that saves to res://. The folder is the game's own files; an exported game
// cannot write there (the docs say so for exported projects), while the editor can, so the
// save works in every test run and fails for the player. The rule finds writes to a `res://`
// path, and the places that read the same path, so one fix keeps both sides in step.

import { defineRule } from './registry.mjs';
import { backtick, docsUrl, some } from './util.mjs';

const OPEN_CALLS = new Set(['open', 'open_compressed', 'open_encrypted', 'open_encrypted_with_pass']);
const SAVE_CALLS = new Set(['save', 'save_encrypted', 'save_encrypted_pass']);
const DIR_WRITES = new Set(['make_dir_absolute', 'make_dir_recursive_absolute', 'remove_absolute', 'rename_absolute', 'copy_absolute']);
const WRITE_MODE = /\b(?:WRITE|WRITE_READ|READ_WRITE)\b/;

/** The string a path expression starts with, and the literal that holds it: `"res://a.json"`, `SAVE_PATH`, `"res://" + name`. */
function stringPath(ctx, node, depth = 0) {
  if (!node || depth > 4) return null;
  switch (node.type) {
    case 'Literal':
      return node.kind === 'string' ? { value: node.value, literal: node, whole: true } : null;
    case 'Name': {
      const decl = ctx.model.consts.get(node.name);
      if (!decl?.init || decl.init.type !== 'Literal') return null;
      return stringPath(ctx, decl.init, depth + 1);
    }
    case 'Binary': {
      if (node.op !== '+' && node.op !== '%') return null;
      const left = stringPath(ctx, node.left, depth + 1);
      return left ? { ...left, whole: false } : null;
    }
    default:
      return null;
  }
}

const isWrite = (ctx, mode) => !!mode && (mode.type === 'Literal' ? ['2', '3', '7'].includes(mode.raw) : WRITE_MODE.test(ctx.text(mode)));

/** Scripts that run from the editor or the command line write to res:// on purpose: that is how a project builds its own data. */
const TOOLING_DIR = /(^|\/)(?:tools?|tests?|build|editor|dev|ci)\//;

/** Editor tooling and build scripts, and any function that asks whether it runs in the editor. */
function isTooling(ctx, call) {
  if (ctx.model.flags.tool || TOOLING_DIR.test(ctx.file.rel)) return true;
  const { native } = ctx.resolver.chain(ctx.model);
  if (native && (/^Editor/.test(native) || native === 'MainLoop' || ctx.facts.isSubclassOf(native, 'MainLoop'))) return true;
  const fn = call._fn;
  return !!fn && some(fn, (n) => (n.type === 'Attr' && n.name === 'is_editor_hint') || (n.type === 'Literal' && n.kind === 'string' && n.value === 'editor' && n._p?.type === 'Call' && n._p.callee?.name === 'has_feature'));
}

/** Calls that write the files they are given: [{ call, via, arg }] with `arg` the path expression. */
function writes(ctx) {
  const out = [];
  for (const call of ctx.nodes('Call')) {
    const c = call.callee;
    if (c.type !== 'Attr') continue;
    const recv = c.obj.type === 'Name' ? c.obj.name : null;
    if (recv === 'FileAccess' && OPEN_CALLS.has(c.name) && isWrite(ctx, call.args[1])) out.push({ call, via: `FileAccess.${c.name}`, arg: call.args[0] });
    else if (recv === 'ResourceSaver' && c.name === 'save') for (const arg of call.args.slice(0, 2)) out.push({ call, via: 'ResourceSaver.save', arg });
    else if (recv === 'DirAccess' && DIR_WRITES.has(c.name)) for (const arg of call.args) out.push({ call, via: `DirAccess.${c.name}`, arg });
    else if (SAVE_CALLS.has(c.name) && (c.obj._t?.name === 'ConfigFile' || /config|cfg/i.test(ctx.text(c.obj)))) out.push({ call, via: `ConfigFile.${c.name}`, arg: call.args[0] });
  }
  return out;
}

function resEdit(ctx, literal) {
  const at = ctx.text(literal).indexOf('res://');
  return { s: literal.s + at, e: literal.s + at + 'res://'.length, text: 'user://' };
}

defineRule({
  id: 'K007',
  family: 'K',
  title: 'Saving to res://',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'A game that writes a save file, a setting or a folder under res://, and the places that read the same path.',
  why: 'res:// holds the game\'s own files. The editor lets a running game write there, so the save works in every test, but an exported game cannot: res:// is read-only there, FileAccess.open() returns null, and the next line that uses the file crashes. user:// is the folder a game may write to on every platform.',
  checkProject(scan, rule, files) {
    const sites = new Map(); // `${file}:${literal.s}` -> site
    const written = new Map(); // full path -> first site
    for (const file of files) {
      const ctx = scan.context(file);
      for (const { call, via, arg } of writes(ctx)) {
        const path = stringPath(ctx, arg);
        if (!path || !path.value.startsWith('res://') || path.value.startsWith('res://addons/')) continue;
        if (isTooling(ctx, call)) continue;
        const key = `${file.rel}:${path.literal.s}`;
        if (sites.has(key)) continue;
        const site = { ctx, file, literal: path.literal, path, via, line: file.position(call.s).line };
        sites.set(key, site);
        if (path.whole && !written.has(path.value)) written.set(path.value, site);
      }
    }
    for (const file of files) {
      const ctx = scan.context(file);
      if (!written.size) break;
      for (const literal of ctx.nodes('Literal')) {
        if (literal.kind !== 'string' || !written.has(literal.value)) continue;
        const key = `${file.rel}:${literal.s}`;
        if (sites.has(key)) continue;
        sites.set(key, { ctx, file, literal, path: { value: literal.value, literal, whole: true }, via: null, line: file.position(literal.s).line });
      }
    }
    for (const site of sites.values()) {
      const { ctx, file, literal, path, via } = site;
      const first = written.get(path.value);
      const where = (s) => `${s.file.rel}:${s.line}`;
      const message = via
        ? `${backtick(via)} writes to ${backtick(path.value)}. res:// is read-only in an exported game, so the save only works when the game runs from the editor.`
        : `${backtick(path.value)} is written at ${where(first)}, and an exported game cannot write to res://. The file it reads here never exists there.`;
      ctx.report(rule, {
        s: literal.s, e: literal.e,
        message,
        fix: {
          tier: 'review',
          note: `Change res:// to user:// in this path${via ? ' and in every place that reads it' : ''}. Saves already written under res:// stay where they are.`,
          edits: [resEdit(ctx, literal)],
        },
        facts: { path: path.value, via },
        docs: [docsUrl(ctx.facts.target, 'tutorials/io/data_paths.html')],
      });
    }
  },
});
