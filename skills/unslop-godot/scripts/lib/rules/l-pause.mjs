// L010: the pause is lifted by a node the pause has stopped.
//
// While `get_tree().paused` is true, Godot stops every node whose Process Mode is Pausable: no
// `_process`, no `_input`, and a button under it gets no clicks. The default, Inherit, takes the
// parent's mode and the root's is Pausable, so a script that unpauses from `_input`, or from the
// handler of a Resume button, sits among the nodes it has just stopped and never runs again.
// The rule reads three things: where a script sets `paused`, which scene nodes the script is
// attached to (and what Process Mode they end up with), and which buttons call which handler.

import { walk } from '../gdscript/parser.mjs';
import { effectiveProcessMode, pathText } from '../project/scene-tree.mjs';
import { defineRule } from './registry.mjs';
import { attachmentsOf, backtick, docsUrl, eolOf, indentAt, indentUnit, squash, targetsOf } from './util.mjs';

/** Functions Godot calls on a node only while that node is allowed to process. */
const CALLBACKS = ['_input', '_unhandled_input', '_unhandled_key_input', '_shortcut_input', '_gui_input', '_process', '_physics_process'];

const MODE_NAMES = { 1: 'Pausable', 2: 'When Paused', 3: 'Always', 4: 'Disabled' };
const sceneName = (res) => res.slice(res.lastIndexOf('/') + 1);

const isTree = (e) => (e.type === 'Call' && e.args.length === 0
    && ((e.callee.type === 'Name' && e.callee.name === 'get_tree') || (e.callee.type === 'Attr' && e.callee.name === 'get_tree' && e.callee.obj.type === 'Self')))
  || (e._t?.k === 'inst' && e._t.name === 'SceneTree');

/** What a value sets the pause to: 'on', 'off', 'toggle' (the opposite of now) or 'set' (something computed). */
function pauseKind(value) {
  if (value.type === 'Literal' && value.kind === 'bool') return value.raw === 'true' ? 'on' : 'off';
  if (value.type === 'Unary' && value.op === 'not') return 'toggle';
  return 'set';
}

/** Where a script sets the pause, and which of its functions call which. */
function readPause(ctx) {
  return ctx.scan.memo(`pause:${ctx.file.res}`, () => {
    ctx.nodes('Assign'); // gives the expressions their types
    const funcs = new Map();
    const sites = [];
    for (const [name, fn] of ctx.model.funcs) {
      if (fn.bodiless) continue;
      const entry = { fn, calls: new Set() };
      funcs.set(name, entry);
      for (const stmt of fn.body) {
        walk(stmt, (node) => {
          if (node.type === 'Lambda') return false; // runs when something calls it, not when the function does
          if (node.type === 'Assign' && node.op === '=' && node.target.type === 'Attr' && node.target.name === 'paused' && isTree(node.target.obj)) {
            sites.push({ fn, tok: node.target.nameTok, kind: pauseKind(node.value) });
          } else if (node.type === 'Call') {
            const c = node.callee;
            if (c.type === 'Attr' && c.name === 'set_pause' && isTree(c.obj) && node.args.length === 1) sites.push({ fn, tok: c.nameTok, kind: pauseKind(node.args[0]) });
            else if (c.type === 'Name') entry.calls.add(c.name);
            else if (c.type === 'Attr' && c.obj.type === 'Self') entry.calls.add(c.name);
          }
          return true;
        });
      }
    }
    const touchesMode = ctx.file.ast.tokens.some((t) => typeof t.v === 'string' && t.v.includes('process_mode'));
    return { funcs, sites, touchesMode };
  });
}

/** The names of the functions that run when `starts` do. */
function reach(funcs, starts) {
  const seen = new Set();
  const todo = [...starts];
  while (todo.length) {
    const name = todo.pop();
    if (seen.has(name) || !funcs.has(name)) continue;
    seen.add(name);
    for (const next of funcs.get(name).calls) todo.push(next);
  }
  return seen;
}

/** The node path an expression names, as `$A/B`, `%A`, `get_node("A/B")` or a variable set to one of those; null otherwise. */
function nodePathOf(ctx, e, depth = 0) {
  if (e.type === 'NodePath') return pathText(e.raw);
  if (e.type === 'Unique') return `%${e.name}`;
  if (e.type === 'Call' && e.args.length === 1 && e.args[0].type === 'Literal' && (e.args[0].kind === 'string' || e.args[0].kind === 'stringname')) {
    const c = e.callee;
    if ((c.type === 'Name' || (c.type === 'Attr' && c.obj.type === 'Self')) && (c.name === 'get_node' || c.name === 'get_node_or_null')) return e.args[0].value;
  }
  if (e.type === 'Name' && depth === 0) {
    const decl = ctx.model.vars.get(e.name);
    if (decl?.init) return nodePathOf(ctx, decl.init, 1);
  }
  return null;
}

/** The function a handler expression names (`h`, `self.h`, `h.bind(1)`), or null. */
function handlerName(e) {
  let base = e;
  while (base.type === 'Call' && base.callee.type === 'Attr' && (base.callee.name === 'bind' || base.callee.name === 'unbind')) base = base.callee.obj;
  if (base.type === 'Name') return base.name;
  if (base.type === 'Attr' && base.obj.type === 'Self') return base.name;
  return null;
}

/** Connections made in code that call a function of this script: `{ method, signal, path, where }`. */
function codeTriggers(ctx, funcs) {
  const out = [];
  for (const call of ctx.nodes('Call')) {
    if (call._cls?.type === 'ClassDecl') continue; // an inner class has its own functions
    const c = call.callee;
    if (c.type !== 'Attr' || c.name !== 'connect') continue;
    let recv;
    let signal;
    let handler;
    if (c.obj.type === 'Attr') { // $Resume.pressed.connect(h)
      recv = c.obj.obj; signal = c.obj.name; handler = call.args[0];
    } else if (call.args[0]?.type === 'Literal' && (call.args[0].kind === 'string' || call.args[0].kind === 'stringname')) { // $Resume.connect("pressed", h)
      recv = c.obj; signal = call.args[0].value; handler = call.args[1];
    } else continue;
    const method = handler ? handlerName(handler) : null;
    const path = nodePathOf(ctx, recv);
    if (!method || !funcs.has(method) || path === null) continue;
    out.push({ method, signal, path, where: `${ctx.file.rel}:${ctx.file.position(call.s).line}` });
  }
  return out;
}

/** How a node comes to be pausable, in words: "Pausable", or "Inherit (and so is everything above it)". */
function modeWords(node) {
  for (let n = node; n; n = n.parent) if (n.processMode === 1) return n === node ? 'Pausable' : `Pausable (set on \`${n.name}\`)`;
  return 'Inherit, and so is everything above it';
}

const isWithin = (node, ancestor) => { for (let n = node; n; n = n.parent) if (n === ancestor) return true; return false; };

defineRule({
  id: 'L010',
  family: 'L',
  title: 'The pause is lifted by a node the pause has stopped',
  severity: 'warning',
  confidence: 'medium',
  tier: 'review',
  languages: ['gdscript', 'scene'],
  summary: 'A script that sets `get_tree().paused` back to false from `_input`/`_process`, or from the handler of a button, on nodes that stop when the game pauses (Process Mode Inherit or Pausable): nothing can unpause the game.',
  why: 'While the tree is paused Godot stops every node whose Process Mode is Pausable. That is the default: Inherit takes the parent\'s mode, and the top of the tree is Pausable. A paused node gets no `_input` and no `_process`, and a paused button gets no clicks (checked in 4.2 and 4.7). So a pause menu, or a script that toggles the pause on a key, stops with the game and the game stays paused. The node that lifts the pause has to be set to Always (it also pauses and unpauses) or When Paused (it only unpauses), and Process Mode on a node reaches everything below it.',
  checkProject(scan, rule, files) {
    const { project } = scan;
    if (project.config.isGodot3) return;
    const readings = new Map();
    for (const file of files) {
      if (file.thirdParty) continue;
      readings.set(file, readPause(scan.context(file)));
    }
    // A game that never pauses has nothing to unpause.
    let pauses = false;
    for (const file of project.scripts.values()) {
      if (file.thirdParty || pauses) continue;
      const r = readings.get(file) ?? readPause(scan.context(file));
      if (r.sites.some((s) => s.kind !== 'off')) pauses = true;
    }
    if (!pauses) return;

    const instanced = project.trees.instancedScenes();
    for (const [file, info] of readings) {
      const unpausing = info.sites.filter((s) => s.kind !== 'on');
      if (!unpausing.length || info.touchesMode) continue;
      const ctx = scan.context(file);
      const trees = project.trees;
      const bases = ctx.resolver.chain(ctx.model).models.map((m) => project.scripts.get(m.path)).filter(Boolean);
      if (bases.some((b) => b !== file && readPause(scan.context(b)).touchesMode)) continue; // a script this one builds on sets the mode
      const setElsewhere = targetsOf(scan, { assigns: ['process_mode'], calls: ['set_process_mode'] });
      let places = attachmentsOf(ctx, file).map((a) => ({ ...a, root: (() => { let n = a.node; while (n.parent) n = n.parent; return n; })() }));
      const hosted = places.filter((p) => !instanced.has(p.root.sceneRes)); // a scene put inside another one is judged where it ends up
      if (hosted.length) places = hosted;
      places = places.filter((p) => {
        const owner = project.scripts.get(p.node.scriptRes);
        if (owner && owner !== file && readPause(scan.context(owner)).touchesMode) return false; // a script built on this one sets the mode
        return !setElsewhere.has(squash(p.node.name)) && !setElsewhere.has(squash(sceneName(p.scene).replace(/\.tscn$/, '')));
      });
      for (const [name, a] of project.autoloads) if (a.script === file) places.push({ autoload: name, node: null });
      if (!places.length) continue;

      const viaCallback = (() => {
        for (const cb of CALLBACKS) {
          if (!info.funcs.has(cb)) continue;
          const names = reach(info.funcs, [cb]);
          const site = unpausing.find((s) => names.has(s.fn.name));
          if (site) return { cb, site, through: site.fn.name === cb ? null : site.fn.name };
        }
        return null;
      })();
      const triggers = codeTriggers(ctx, info.funcs);
      const settingPauses = info.sites.some((s) => s.kind !== 'off');

      const problems = [];
      for (const place of places) {
        if (place.autoload) {
          if (viaCallback) problems.push({ kind: 'callback', place, ...viaCallback, ui: true });
          continue;
        }
        const node = place.node;
        const viaNode = effectiveProcessMode(node);
        if (viaCallback && viaNode === 1) problems.push({ kind: 'callback', place, ...viaCallback, ui: isUi(ctx, node) });
        const wired = [
          ...node.connectionsIn.map((c) => ({ method: c.method, signal: c.signal, path: c.rel, where: `${sceneName(c.scene)}:${c.line}` })),
          ...triggers,
        ];
        for (const t of wired) {
          if (!info.funcs.has(t.method)) continue;
          const names = reach(info.funcs, [t.method]);
          const site = unpausing.find((s) => names.has(s.fn.name));
          if (!site) continue;
          const found = trees.resolve(node, t.path);
          const emitter = found.node;
          if (!emitter || emitter.unknown || !emitter.type) continue;
          const kind = ctx.facts.isSubclassOf(emitter.type, 'Control') ? 'control' : emitter.type === 'Timer' ? 'timer' : null;
          if (!kind || effectiveProcessMode(emitter) !== 1) continue;
          problems.push({ kind: 'signal', place, site, trigger: t, emitter, emitterKind: kind, inside: isWithin(emitter, node), ui: isUi(ctx, node) });
        }
      }
      if (!problems.length) continue;

      const first = problems[0];
      const mode = settingPauses ? 'PROCESS_MODE_ALWAYS' : 'PROCESS_MODE_WHEN_PAUSED';
      const modeName = settingPauses ? 'Always' : 'When Paused';
      const where = (p) => (p.place.autoload ? `the autoload \`${p.place.autoload}\`` : `\`${p.place.node.name}\` in ${sceneName(p.place.scene)}`);
      let message;
      let site;
      if (first.kind === 'callback') {
        site = first.site;
        const how = first.through ? `${backtick(first.cb)} (through ${backtick(first.through)})` : backtick(first.cb);
        message = first.place.autoload
          ? `${how} lifts the pause, but ${where(first)} stops with the game, so once the game is paused Godot no longer calls ${backtick(first.cb)} and nothing can lift the pause.`
          : `${how} lifts the pause, but ${where(first)} is paused with the game (its Process Mode is ${modeWords(first.place.node)}), so once the game is paused Godot no longer calls ${backtick(first.cb)} and nothing can lift the pause.`;
      } else {
        site = first.site;
        const what = first.emitterKind === 'timer' ? 'a paused Timer does not count down' : 'a paused button gets no clicks';
        message = `${backtick(first.trigger.method)} lifts the pause, but the node that calls it, \`${first.emitter.name}\` (its \`${first.trigger.signal}\` signal, connected at ${first.trigger.where}), is paused with the game (its Process Mode is ${modeWords(first.emitter)}), and ${what}. The function is never called while the game is paused.`;
      }
      if (problems.length > 1) message += ` The same holds in ${problems.length - 1} other place${problems.length === 2 ? '' : 's'}.`;

      const fixable = problems.every((p) => p.ui && (p.kind === 'callback' || p.inside));
      let edits;
      if (fixable) edits = readyEdit(ctx, info, mode);
      ctx.report(rule, {
        s: site.tok.s, e: site.tok.e,
        message,
        fix: edits
          ? { tier: 'review', note: `Set the Process Mode of this script's node to ${modeName}, which also covers everything below it. The fix does it at the start of \`_ready()\`. ${settingPauses ? 'The same script also pauses, so it has to keep running while the game is not paused.' : 'The script only lifts the pause, so it only has to run while the game is paused.'}`, edits }
          : { tier: 'manual', note: `Put the code that lifts the pause on a node of its own (a plain \`Node\` or the menu itself) and set that node's Process Mode to ${modeName} in the inspector. Setting it on a node with the game below it would keep the whole game running while paused.` },
        docs: [docsUrl(project.target, 'tutorials/scripting/pausing_games.html')],
        facts: { via: first.kind, script: file.rel, mode: modeName },
      });
    }
  },
});

/** A node that holds only interface, or no children: where Always or When Paused does not keep a game running. */
function isUi(ctx, node) {
  if (node.unknown) return false;
  if (node.type && (ctx.facts.isSubclassOf(node.type, 'Control') || ctx.facts.isSubclassOf(node.type, 'CanvasLayer') || ctx.facts.isSubclassOf(node.type, 'Window'))) return true;
  return node.children.size === 0 && !!node.type;
}

/** The edit that sets the Process Mode first thing in `_ready()`, or adds `_ready()`. */
function readyEdit(ctx, info, mode) {
  const { file } = ctx;
  const line = `process_mode = Node.${mode}`;
  const ready = info.funcs.get('_ready');
  if (ready) {
    const first = ready.fn.body[0];
    if (!first || file.position(first.s).line === file.position(ready.fn.nameTok.s).line) return null;
    return [{ s: first.s, e: first.s, text: `${line}${eolOf(file)}${indentAt(file, first.s)}` }];
  }
  const eol = eolOf(file);
  const end = file.src.trimEnd().length;
  return [{ s: end, e: file.src.length, text: `${eol}${eol}${eol}func _ready() -> void:${eol}${indentUnit(file)}${line}${eol}` }];
}
