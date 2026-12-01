// S: structure. These are advice, never errors: the code runs, and whether it is the shape a
// project wants is a judgment. Every finding is `advisory` with `judgment` confidence, names the
// evidence it saw, and offers an alternative; none of them has an automatic fix. The pages of
// Godot's best-practices section for the project's version are what the advice rests on.

import { defineRule } from './registry.mjs';
import { backtick, calleeOf, docsUrl, joinList } from './util.mjs';

const compact = (text) => text.replace(/\s+/g, '');

const NODE_ALTERNATIVES = 'tutorials/best_practices/node_alternatives.html';
const AUTOLOADS = 'tutorials/best_practices/autoloads_versus_regular_nodes.html';
const SCENE_ORGANIZATION = 'tutorials/best_practices/scene_organization.html';
const SIGNALS = 'tutorials/scripting/gdscript/gdscript_basics.html#signals';

// ---------------------------------------------------------------------------
// S001: a Node that is only a bag of values

const TREE_CALLS = new Set(['add_child', 'add_sibling', 'reparent']);
const TEST_FILE = /(?:^|\/)(?:tests?|spec)\/|(?:^|\/)test_[^/]*$/;

/** What in this script shows that it lives in the scene tree, or null when nothing does. */
function treeUse(ctx) {
  const { model, facts } = ctx;
  for (const fn of model.funcs.values()) {
    const hit = facts.resolve('Node', fn.name);
    if (hit?.kind === 'method' && hit.owner !== 'Object' && /\bvirtual\b/.test(String(hit.flags ?? ''))) return `${fn.name}()`;
  }
  if (ctx.nodes('NodePath').length || ctx.nodes('Unique').length) return 'a node path';
  const local = new Set([
    ...ctx.nodes('VarDecl').filter((v) => v.local).map((v) => v.name),
    ...ctx.nodes('Param').map((p) => p.name),
    ...ctx.nodes('For').map((f) => f.varName),
    ...ctx.nodes('PatternBind').map((b) => b.name),
  ]);
  const ownsNodeMember = (name) => {
    if (local.has(name) || model.declares(name)) return false;
    const hit = facts.resolve('Node', name);
    return !!hit && hit.owner !== 'Object' && hit.kind !== 'constant';
  };
  for (const n of ctx.nodes('Name')) if (!n.keyword && ownsNodeMember(n.name)) return n.name;
  for (const a of ctx.nodes('Attr')) if (a.obj.type === 'Self' && ownsNodeMember(a.name)) return a.name;
  return null;
}

/** True when this `.new()` call is handed to the tree right away, or its variable is. */
function addedToTree(call) {
  const parent = call._p;
  if (parent?.type === 'Call' && parent.args.includes(call) && TREE_CALLS.has(calleeOf(parent).name)) return true;
  let name = null;
  if (parent?.type === 'VarDecl' && parent.init === call) name = parent.name;
  else if (parent?.type === 'Assign' && parent.value === call && parent.target.type === 'Name') name = parent.target.name;
  if (!name || !call._fn) return false;
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (node.type === 'Call' && TREE_CALLS.has(calleeOf(node).name) && node.args.some((a) => a.type === 'Name' && a.name === name)) found = true;
    for (const key of ['args', 'callee', 'body', 'branches', 'cond', 'expr', 'init', 'value', 'arg', 'obj']) {
      const v = node[key];
      if (Array.isArray(v)) v.forEach((c) => c && typeof c === 'object' && visit(c));
      else if (v && typeof v === 'object') visit(v);
    }
  };
  for (const stmt of call._fn.body) visit(stmt);
  return found;
}

/** Where the project makes one of this script's objects with `.new()` and does not hand it to the tree. */
function creationSite(ctx) {
  const { scan, file, model } = ctx;
  const sites = scan.memo('s001-new-sites', () => {
    const byClass = new Map(); // class_name or res path -> { plain: first site that does not add it to the tree, added: some site does }
    for (const other of scan.project.ownScripts()) {
      if (TEST_FILE.test(other.rel)) continue; // tests make things in odd ways: they are no evidence of how the game uses a class
      const octx = scan.context(other);
      for (const call of octx.nodes('Call')) {
        const callee = calleeOf(call);
        if (callee.name !== 'new' || !callee.recv) continue;
        let key = null;
        if (callee.recv.type === 'Name') key = callee.recv.name;
        else if (callee.recv.type === 'Call' && ['preload', 'load'].includes(calleeOf(callee.recv).name)) {
          const arg = callee.recv.args[0];
          if (arg?.type === 'Literal' && arg.kind === 'string') key = arg.value;
        }
        if (!key) continue;
        const entry = byClass.get(key) ?? byClass.set(key, { plain: null, added: false }).get(key);
        if (addedToTree(call)) entry.added = true;
        else entry.plain ??= `${other.rel}:${other.position(call.s).line}`;
      }
    }
    return byClass;
  });
  const entries = [sites.get(model.className), sites.get(file.res)].filter(Boolean);
  if (entries.some((entry) => entry.added)) return null; // somewhere the project puts an instance in the tree: it is used as a node
  return entries.find((entry) => entry.plain)?.plain ?? null;
}

defineRule({
  id: 'S001',
  family: 'S',
  title: 'A Node that only holds values',
  severity: 'advisory',
  confidence: 'judgment',
  tier: 'none',
  summary: '`class_name Item extends Node` with no tree callbacks, no children and no node lookups, created with `Item.new()` and never added to the tree.',
  why: 'A Node costs more than a plain object and is not freed when the last reference goes: a node made with `.new()` and never added to the tree stays in memory until something calls `free()` or `queue_free()` on it, which is how orphan nodes pile up. A script that only holds values or logic does not need the tree. `RefCounted` is freed when nothing refers to it any more, and `Resource` can also be saved and edited in the inspector.',
  check(ctx, rule) {
    const { model, project, file } = ctx;
    if (!model || model.flags.tool || !model.extendsDecl) return;
    const chain = ctx.resolver.chain(model);
    if (!chain.complete || chain.native !== 'Node' || chain.models.length !== 1) return;
    if ([...project.autoloads.values()].some((a) => a.script === file)) return;
    if (project.trees.attachments(file.res).length) return;
    if (project.ownScripts().some((other) => other !== file && ctx.resolver.chain(other.model).models.includes(model))) return; // a base class for other scripts
    if (treeUse(ctx)) return;
    const site = creationSite(ctx);
    if (!site) return;
    const name = model.className ?? file.rel.replace(/^.*\//, '');
    const tok = model.extendsDecl.tok;
    ctx.report(rule, {
      s: tok.s, e: tok.e,
      message: `${backtick(name)} extends ${backtick('Node')} but never uses the scene tree (no tree callbacks, no children, no node paths), and ${site} creates it with ${backtick('.new()')} without adding it to a scene. A node made that way is not freed on its own, so each one lives until something calls ${backtick('free()')}.`,
      fix: { tier: 'none', note: `If it only holds values or logic, ${backtick('extends RefCounted')} is freed automatically, and ${backtick('extends Resource')} can also be saved and edited in the inspector. Check first that nothing calls ${backtick('add_child()')}, ${backtick('queue_free()')} or ${backtick('get_node()')} on its instances. Offer this to the owner; it is a design choice.` },
      facts: { script: name, createdAt: site },
      docs: [docsUrl(ctx.target, NODE_ALTERNATIVES)],
    });
  },
});

// ---------------------------------------------------------------------------
// S002: autoload overuse

const MANY_AUTOLOADS = 12;
const BIG_AUTOLOAD_LINES = 400;
const BIG_AUTOLOAD_FUNCS = 20;

const ownAutoloads = (project) => [...project.autoloads].filter(([, a]) => !a.path.startsWith('res://addons/'));

defineRule({
  id: 'S002',
  family: 'S',
  title: 'Autoload that does too much, or too many autoloads',
  severity: 'advisory',
  confidence: 'judgment',
  tier: 'none',
  summary: 'An autoload script of 400 lines and 20 functions, or a project with twelve autoloads of its own.',
  why: 'An autoload is always loaded and global, which is right for a service that has no scene (a save system, settings, an event bus) and costly for gameplay state that belongs to a scene: it stays alive between levels, anything can change it, and the code that reads it cannot be tried on its own. The more an autoload holds, the harder it is to say what depends on what.',
  languages: ['gdscript', 'project'],
  check(ctx, rule) {
    const { model, project, file } = ctx;
    if (!model || !file.rel.endsWith('.gd')) return;
    const entry = ownAutoloads(project).find(([, a]) => a.script === file);
    if (!entry) return;
    const lines = file.src.replace(/\s+$/, '').split('\n').length;
    const funcs = model.funcs.size;
    if (lines < BIG_AUTOLOAD_LINES || funcs < BIG_AUTOLOAD_FUNCS) return;
    const anchor = model.classNameNode ?? model.extendsDecl?.tok ?? ctx.ast.body[0];
    const [name] = entry;
    ctx.report(rule, {
      s: anchor?.s ?? 0, e: anchor?.e ?? 0,
      message: `The autoload ${backtick(name)} has ${lines} lines, ${funcs} functions and ${model.vars.size} variables. An autoload this size usually holds more than one job.`,
      fix: { tier: 'none', note: `Keep in the autoload what has no scene of its own (saving, settings, an event bus). Move state that belongs to a level or a character into that scene's script, and split unrelated jobs into separate scripts or resources. Offer this to the owner; it is a design choice.` },
      facts: { autoload: name, lines, functions: funcs },
      docs: [docsUrl(ctx.target, AUTOLOADS)],
    });
  },
  checkProject(scan, rule) {
    const project = scan.project;
    const own = ownAutoloads(project);
    if (own.length < MANY_AUTOLOADS) return;
    const config = project.configFile;
    const at = config.src.search(/^\[autoload\]/m);
    const line = at === -1 ? 1 : config.position(at).line;
    const s = config.lineStarts[line - 1];
    const e = config.lineStarts[line] ?? config.src.length;
    scan.context(config).report(rule, {
      s, e,
      message: `The project has ${own.length} autoloads of its own (${joinList(own.map(([name]) => backtick(name)))}). Each one is global state that is always loaded.`,
      fix: { tier: 'none', note: `Keep autoloads for services with no scene (saving, settings, an event bus, an audio manager). Gameplay state is easier to follow in the scene that owns it. Offer this to the owner; it is a design choice.` },
      facts: { count: own.length, autoloads: own.map(([name]) => name) },
      docs: [docsUrl(project.facts.target, AUTOLOADS)],
    });
  },
});

// ---------------------------------------------------------------------------
// S003: reaching up or across the tree

const PATH_CALLS = new Set(['get_node', 'get_node_or_null', 'has_node']);

const upCount = (path) => (/^(?:\.\.\/)*\.\.\/?/.exec(path)?.[0].match(/\.\./g) ?? []).length;

/** The string a node-path argument holds, from a `$"a/b"` literal, a string, or a NodePath("...") call. */
function pathText(ctx, node) {
  if (node.type === 'NodePath') return node.raw.replace(/^\$\s*/, '').replace(/^["']|["']$/g, '');
  if (node.type === 'Literal' && (node.kind === 'string' || node.kind === 'stringname' || node.kind === 'nodepath')) return node.value;
  return null;
}

defineRule({
  id: 'S003',
  family: 'S',
  title: 'Reaching up or across the scene tree',
  severity: 'advisory',
  confidence: 'judgment',
  tier: 'none',
  summary: '`get_parent().get_parent()`, `$"../../Player"`, `get_node("/root/Main/World/Player")`: a script that only works when the tree has exactly this shape.',
  why: 'A script that climbs two levels up, or names a node by its place in another branch, breaks when someone moves a node or reuses the scene somewhere else, and it cannot be tried alone. Godot\'s advice is "call down, signal up": a parent calls its children, and a child tells the world something happened with a signal. A node a script needs can be given to it in the inspector (`@export var target: Node2D`), found by group, or named once inside its own scene with `%Name`.',
  check(ctx, rule) {
    const { project } = ctx;
    const autoloads = new Set(project.autoloads.keys());
    const say = (node, what, hint) => ctx.report(rule, {
      s: node.s, e: node.e,
      message: `${what} The script only works while the tree has exactly this shape: moving the node or using the scene elsewhere breaks it.`,
      fix: { tier: 'none', note: hint },
      docs: [docsUrl(ctx.target, SCENE_ORGANIZATION)],
    });

    for (const call of ctx.nodes('Call')) {
      const callee = calleeOf(call);
      if (callee.name === 'get_parent') {
        const inner = callee.recv?.type === 'Call' && calleeOf(callee.recv).name === 'get_parent' ? callee.recv : null;
        const outer = call._p?.type === 'Attr' && call._p.name === 'get_parent' && call._p.obj === call;
        if (inner && !outer) {
          let depth = 0;
          for (let c = call; c?.type === 'Call' && calleeOf(c).name === 'get_parent'; c = calleeOf(c).recv) depth++;
          say(call, `${backtick(ctx.text(call))} climbs ${depth} levels up the tree.`, `Have the parent hand this script what it needs (an ${backtick('@export var')} set in the inspector, or an argument), or let this script emit a signal the parent connects. Offer this to the owner; it is a design choice.`);
        }
        continue;
      }
      if (PATH_CALLS.has(callee.name) && call.args[0]) {
        const text = pathText(ctx, call.args[0]);
        if (text === null) continue;
        const absolute = /^\/root\/([^/]+)\/.+/.exec(text);
        if (upCount(text) >= 2) {
          say(call, `${backtick(ctx.text(call))} climbs ${upCount(text)} levels up the tree.`, `Have the parent hand this script the node (an ${backtick('@export var')} set in the inspector), or use a group or a ${backtick('%UniqueName')} inside the scene. Offer this to the owner; it is a design choice.`);
        } else if (absolute && !autoloads.has(absolute[1])) {
          say(call, `${backtick(ctx.text(call))} names a node by its path from the root of the running game.`, `Give this script the node with an ${backtick('@export var')}, or look it up by group. A path from ${backtick('/root')} breaks when the scene is started on its own or placed in another scene.`);
        } else if (callee.recv && /^get_tree\(\)\.(?:root|current_scene)$/.test(compact(ctx.text(callee.recv))) && /\/[^/]+/.test(text) && !text.startsWith('/')) {
          say(call, `${backtick(ctx.text(call))} names a node by its path from the root of the running game.`, `Give this script the node with an ${backtick('@export var')}, or look it up by group. A path from the scene root breaks when the scene is placed inside another.`);
        }
      }
    }
    for (const node of ctx.nodes('NodePath')) {
      const text = pathText(ctx, node);
      if (text && upCount(text) >= 2) {
        say(node, `${backtick(ctx.text(node))} climbs ${upCount(text)} levels up the tree.`, `Have the parent hand this script the node (an ${backtick('@export var')} set in the inspector), or use a group or a ${backtick('%UniqueName')} inside the scene. Offer this to the owner; it is a design choice.`);
      }
    }
  },
});

// ---------------------------------------------------------------------------
// S004: polling for a change

const FRAME_WAIT = /\b(?:process_frame|physics_frame)\b|\bcreate_timer\(/;

defineRule({
  id: 'S004',
  family: 'S',
  title: 'Polling for a change instead of using a signal',
  severity: 'advisory',
  confidence: 'judgment',
  tier: 'none',
  summary: '`if health != last_health:` in `_process`, or `while not loaded: await get_tree().process_frame`.',
  why: 'Checking every frame whether something changed means the code that notices is separate from the code that changes it, and it runs sixty times a second to learn something that happens now and then. A signal is sent at the moment of the change, to whoever listens, with no check in between. A setter that emits `changed(new_value)` is the usual shape; a loop that waits for a flag can `await` the signal instead.',
  check(ctx, rule) {
    const { model } = ctx;
    const member = (name) => model.vars.has(name);
    const reportAt = (node, message) => ctx.report(rule, {
      s: node.s, e: node.e,
      message,
      fix: { tier: 'none', note: `Emit a signal where the value changes (a setter on the variable: ${backtick('var health: int = 100: set(v): health = v; health_changed.emit(v)')}) and connect the code that reacts to it. Offer this to the owner; it changes how two parts talk.` },
      docs: [docsUrl(ctx.target, SIGNALS)],
    });

    // The member variable an expression is read from: `health`, `self.health`, `stats.health` (stats being a member).
    const rootMember = (node) => {
      let n = node;
      while (n?.type === 'Attr') n = n.obj;
      if (n?.type === 'Self') return node.type === 'Attr' ? node.name : null;
      return n?.type === 'Name' && member(n.name) ? n.name : null;
    };
    // True when some function other than `fn` assigns to the member: the change comes from other code.
    const changedElsewhere = (name, fn) => ctx.nodes('Assign').some((a) => {
      if (a._fn === fn) return false;
      let t = a.target;
      while (t?.type === 'Attr' || t?.type === 'Index') t = t.obj;
      return (t?.type === 'Name' && t.name === name) || (a.target.type === 'Attr' && a.target.obj.type === 'Self' && a.target.name === name);
    });

    for (const branch of ctx.nodes('Branch')) {
      const fn = branch._fn;
      if (!fn || branch._lambda || !['_process', '_physics_process'].includes(fn.name) || !branch.cond) continue;
      const cond = branch.cond;
      if (cond.type !== 'Binary' || cond.op !== '!=') continue;
      for (const [remembered, current] of [[cond.left, cond.right], [cond.right, cond.left]]) {
        if (remembered.type !== 'Name' || !member(remembered.name)) continue;
        // `new_anim != current_anim` guards a call with a value worked out this frame: no event exists to wait for.
        const source = rootMember(current);
        if (!source || source === remembered.name || !changedElsewhere(source, fn)) continue;
        const wanted = compact(ctx.text(current));
        const stores = branch.body.some((st) => st.type === 'Assign' && st.op === '=' && st.target.type === 'Name' && st.target.name === remembered.name && compact(ctx.text(st.value)) === wanted);
        if (!stores) continue;
        reportAt(cond, `${backtick(`${ctx.text(cond)}`)} in ${backtick(`${fn.name}()`)} compares a value with the copy kept from the last frame to find out that it changed. That check runs every frame to notice something that happens now and then.`);
        break;
      }
    }

    for (const loop of ctx.nodes('While')) {
      if (!loop.cond || !loop.body.length) continue;
      const waits = loop.body.every((st) => st.type === 'ExprStmt' && st.expr.type === 'Await' && FRAME_WAIT.test(compact(ctx.text(st.expr))));
      if (!waits) continue;
      const names = [];
      const collect = (n) => { if (n.type === 'Name' && member(n.name)) names.push(n.name); else if (n.type === 'Unary') collect(n.arg); else if (n.type === 'Binary') { collect(n.left); collect(n.right); } };
      collect(loop.cond);
      if (!names.length) continue;
      reportAt(loop, `This loop waits until ${backtick(ctx.text(loop.cond))} changes by checking it again every time round (${backtick(ctx.text(loop.body[0].expr))}).`);
    }
  },
});
