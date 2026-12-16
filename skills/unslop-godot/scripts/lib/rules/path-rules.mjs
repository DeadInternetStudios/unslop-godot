// Rules that check the names a script uses against the project: files under res://,
// node paths against the scenes the script is attached to, and input actions against
// the input map. The project is the source of truth; when it cannot give an answer
// (a path built at runtime, a scene that cannot be read) the rule stays silent.

import { forEachChild } from '../gdscript/parser.mjs';
import { pathText } from '../project/scene-tree.mjs';
import { nearest, strongMatch } from '../util/distance.mjs';
import { defineRule } from './registry.mjs';
import { attachmentsOf, backtick, calleeOf, joinList } from './util.mjs';

const isString = (n) => n?.type === 'Literal' && (n.kind === 'string' || n.kind === 'stringname' || n.kind === 'nodepath');

/** Replace the text between the quotes of a string literal node, keeping its quote style and prefix. */
function replaceContent(ctx, lit, content) {
  const raw = ctx.text(lit);
  const m = /^([&^]?)(["']{1,3})([\s\S]*)\2$/.exec(raw);
  if (!m) return null;
  return { s: lit.s, e: lit.e, text: `${m[1]}${m[2]}${content}${m[2]}` };
}

// ---- R012: a res:// path with no file behind it ------------------------------------------------

const LOAD_NAMES = new Set(['preload', 'load']);
const LOAD_METHODS = new Map([
  ['load', 'ResourceLoader'],
  ['load_threaded_request', 'ResourceLoader'],
  ['change_scene_to_file', null],
]);
const EXISTS_METHODS = new Map([
  ['exists', 'ResourceLoader'],
  ['file_exists', 'FileAccess'],
  ['dir_exists', 'DirAccess'],
  ['dir_exists_absolute', 'DirAccess'],
]);

/** The res:// string a call loads, as { lit, path } where `lit` is the string literal to point at. */
function loadedPath(ctx, call) {
  const c = calleeOf(call);
  if (!c.name || !call.args.length) return null;
  const direct = c.recv === null && LOAD_NAMES.has(c.name);
  const method = c.recv !== null && LOAD_METHODS.has(c.name) && (LOAD_METHODS.get(c.name) === null || (c.recv.type === 'Name' && c.recv.name === LOAD_METHODS.get(c.name)));
  if (!direct && !method) return null;
  let arg = call.args[0];
  if (arg.type === 'Name') {
    const decl = ctx.model.consts.get(arg.name);
    if (decl?.init && isString(decl.init)) arg = decl.init; // preload(PATH) with a constant path
    else return null;
  }
  if (!isString(arg) || arg.kind === 'nodepath' || typeof arg.value !== 'string') return null;
  return { lit: arg, path: arg.value, call };
}

function guardedPaths(ctx) {
  const out = new Set();
  for (const call of ctx.nodes('Call')) {
    const c = calleeOf(call);
    if (!c.name) continue;
    const owner = EXISTS_METHODS.get(c.name);
    const isExists = c.recv !== null && owner !== undefined && c.recv.type === 'Name' && c.recv.name === owner;
    if (isExists && isString(call.args[0])) out.add(call.args[0].value);
  }
  return out;
}

defineRule({
  id: 'R012',
  needsProject: true,
  family: 'R',
  title: 'File path that does not exist',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: 'preload(), load() or change_scene_to_file() with a res:// path that names no file, or a file that differs only in letter case.',
  why: 'A preload of a missing file stops the script from loading ("Preload file ... does not exist"). load() prints "Resource file not found" and returns null, and the next line fails on null. File names are case sensitive in exported games and on Linux, so a path that only matches in another letter case works in the editor on Windows and macOS and fails in the export.',
  check(ctx, rule) {
    const { project } = ctx;
    const assets = project.assets;
    let guarded = null;
    for (const call of ctx.nodes('Call')) {
      const hit = loadedPath(ctx, call);
      if (!hit) continue;
      const { path, lit } = hit;
      if (!path.startsWith('res://') || /[%{*]|::/.test(path) || /^res:\/\/(\.godot|addons)\//.test(path) || path.endsWith('/')) continue;
      if (assets.hasFile(path)) continue;
      guarded ??= guardedPaths(ctx);
      if (guarded.has(path)) continue;
      const swap = assets.otherCase(path);
      const moved = swap ? [] : assets.sameName(path).filter((p) => !/^res:\/\/(\.godot|addons)\//.test(p));
      const better = swap ?? (moved.length === 1 ? moved[0] : null);
      const edit = better ? replaceContent(ctx, lit, better) : null;
      let message = `${backtick(path)} does not exist.`;
      if (swap) message += ` A file named ${backtick(swap)} does. File names are case sensitive in exported games and on Linux, so this can work in the editor and fail in an export.`;
      else if (moved.length === 1) message += ` ${backtick(moved[0])} has that file name, so the file was probably moved.`;
      else if (moved.length > 1) message += ` Files with that name: ${joinList(moved.slice(0, 3).map(backtick))}.`;
      ctx.report(rule, {
        node: lit,
        message,
        fix: {
          tier: better ? 'review' : 'manual',
          note: better ? `Use ${backtick(better)}.` : 'Copy the real path from the FileSystem dock (right click the file, Copy Path), or remove the call.',
          edits: edit ? [edit] : undefined,
        },
        facts: { path },
      });
    }
  },
});

// ---- R003: a node path that is not in the scene ----------------------------------------------

const NAME_SETTERS = new Set(['set_name']);

/** Names the project gives to nodes in code (`n.name = "X"`), and the scripts that name nodes with something computed. */
function nodeNamesInCode(scan) {
  return scan.memo('node-names', () => {
    const literal = new Set();
    const dynamic = new Set();
    for (const file of scan.project.scripts.values()) {
      const visit = (node) => {
        if (node.type === 'Assign' && node.op === '=' && node.target.type === 'Attr' && node.target.name === 'name') {
          if (isString(node.value) && node.value.kind === 'string') literal.add(node.value.value); else dynamic.add(file);
        } else if (node.type === 'Call' && node.callee.type === 'Attr' && NAME_SETTERS.has(node.callee.name)) {
          if (isString(node.args[0])) literal.add(node.args[0].value); else dynamic.add(file);
        }
        forEachChild(node, visit);
      };
      for (const stmt of file.ast.body) visit(stmt);
    }
    const uniqueInCode = [...scan.project.scripts.values()].some((f) => f.src.includes('unique_name_in_owner'));
    return { literal, dynamic, uniqueInCode };
  });
}

/** A node with no children in the scene is usually a place the game puts children while it runs; so is one whose script calls add_child. */
function fillsAtRuntime(project, node) {
  if (node.unknown || node.children.size === 0) return true;
  const script = node.scriptRes ? project.scripts.get(node.scriptRes) : null;
  return !!script && /\badd_child\s*\(|\badd_sibling\s*\(/.test(script.src);
}

/** Every `$Path`, `%Name` and `get_node("path")` that runs on the script's own node. */
function nodeLookups(ctx) {
  const out = [];
  for (const n of [...ctx.nodes('NodePath'), ...ctx.nodes('Unique')]) {
    if (n._cls !== ctx.model) continue;
    out.push({ node: n, path: n.type === 'Unique' ? `%${n.name}` : pathText(n.raw), kind: 'syntax' });
  }
  for (const call of ctx.nodes('Call')) {
    if (call._cls !== ctx.model) continue;
    const c = calleeOf(call);
    if (c.name !== 'get_node') continue;
    if (c.recv !== null && c.recv.type !== 'Self') continue;
    const arg = call.args[0];
    if (!isString(arg) || call.args.length !== 1) continue;
    out.push({ node: arg, path: arg.value, kind: 'call' });
  }
  return out;
}

const sceneName = (res) => res.slice(res.lastIndexOf('/') + 1);

defineRule({
  id: 'R003',
  family: 'R',
  title: 'Node path that is not in the scene',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: '$Name, %Name or get_node("path") that names a node the script\'s scene does not have.',
  why: 'The path is followed from the node the script is attached to. When no node has that name, Godot prints "Node not found" and returns null, and the first use of the variable fails with an "Invalid access" error on a null instance.',
  check(ctx, rule) {
    const { file, project } = ctx;
    if (file.thirdParty) return;
    const lookups = nodeLookups(ctx);
    if (!lookups.length) return;
    if (project.autoloads && [...project.autoloads.values()].some((a) => a.script === file)) return;
    const names = nodeNamesInCode(ctx.scan);
    if (names.dynamic.has(file)) return;
    const attachments = attachmentsOf(ctx, file);
    if (!attachments.length) return;
    const trees = project.trees;
    for (const lookup of lookups) {
      const tries = attachments.map((a) => ({ a, r: trees.resolve(a.node, lookup.path) }));
      if (tries.some((t) => !t.r.missing)) continue; // found, or cannot be told, in at least one scene
      const first = tries[0];
      const miss = first.r.missing;
      if (names.literal.has(miss.name.replace(/^%/, ''))) continue; // some script gives a node that name while the game runs
      if (!miss.unique && fillsAtRuntime(project, miss.at)) continue; // an empty container, or one whose script adds children
      if (miss.unique && names.uniqueInCode) continue;
      const scenes = [...new Set(tries.map((t) => t.a.scene))];
      const holder = first.a.node;
      const kids = [...miss.at.children.keys()];
      const candidates = miss.unique ? [] : kids;
      const better = miss.unique ? null : strongMatch(miss.name, candidates);
      const where = miss.at === holder ? `below \`${holder.name}\`` : `below \`${miss.at.name}\``;
      let message = miss.unique
        ? `\`${lookup.node.type === 'Unique' ? lookup.node.raw : lookup.path}\` finds no node with a unique name \`${miss.name.slice(1)}\` in \`${sceneName(first.a.scene)}\`.`
        : `\`${lookup.kind === 'syntax' ? lookup.node.raw : `get_node("${lookup.path}")`}\` finds no node called \`${miss.name}\` ${where} in \`${sceneName(first.a.scene)}\`.`;
      if (scenes.length > 1) message += ` The script is attached in ${scenes.length} scenes and none of them has it.`;
      if (!miss.unique) {
        message += kids.length ? ` The children there are ${joinList(kids.slice(0, 6).map(backtick))}${kids.length > 6 ? ' and more' : ''}.` : ' That node has no children.';
      } else message += ' A node needs "Access as Unique Name" turned on (right click it in the Scene dock).';
      let edit = null;
      if (better) {
        const segments = lookup.path.split('/');
        const at = segments.findIndex((seg) => seg === miss.name);
        if (at !== -1) {
          segments[at] = better;
          const next = segments.join('/');
          if (lookup.kind === 'call') edit = replaceContent(ctx, lookup.node, next);
          else if (lookup.node.type === 'NodePath') {
            const quoted = lookup.node.raw.startsWith('$"') || lookup.node.raw.startsWith("$'");
            edit = { s: lookup.node.s, e: lookup.node.e, text: quoted || /[^\w/%.]/.test(next) ? `$"${next}"` : `$${next}` };
          }
        }
      }
      ctx.report(rule, {
        node: lookup.node,
        message,
        fix: {
          tier: edit ? 'review' : 'manual',
          note: edit ? `Use ${backtick(better)}.` : 'Use the name the node has in the Scene dock, or add the node to the scene.',
          edits: edit ? [edit] : undefined,
        },
        facts: { path: lookup.path, scene: first.a.scene },
      });
    }
  },
});

// ---- R002: an input action nobody defined ------------------------------------------------------

const INPUT_CALLS = new Map([
  ['is_action_pressed', [0]], ['is_action_just_pressed', [0]], ['is_action_just_released', [0]],
  ['get_action_strength', [0]], ['get_action_raw_strength', [0]], ['action_press', [0]], ['action_release', [0]],
  ['get_axis', [0, 1]], ['get_vector', [0, 1, 2, 3]],
]);
const EVENT_CALLS = new Map([['is_action', [0]], ['is_action_pressed', [0]], ['is_action_released', [0]], ['get_action_strength', [0]]]);
const EVENT_HANDLERS = new Set(['_input', '_unhandled_input', '_unhandled_key_input', '_gui_input', '_shortcut_input']);

function isInputEvent(ctx, recv) {
  const t = recv._t;
  if (t?.k === 'inst' && ctx.facts.hasClass(t.name) && ctx.facts.isSubclassOf(t.name, 'InputEvent')) return true;
  if (recv.type !== 'Name' || !recv._fn || recv._fn.name === undefined) return false;
  if (!EVENT_HANDLERS.has(recv._fn.name)) return false;
  return recv._fn.params.some((p) => p.name === recv.name);
}

/** Actions a project can have: the input map, Godot's built-in ui_* actions, and any added in code. */
function knownActions(scan) {
  return scan.memo('actions', () => {
    const names = new Set(scan.project.config.inputActions.keys());
    let dynamic = false;
    for (const file of scan.project.scripts.values()) {
      const visit = (node) => {
        if (node.type === 'Call' && node.callee.type === 'Attr' && ['add_action', 'action_add_event'].includes(node.callee.name) && node.callee.obj.type === 'Name' && node.callee.obj.name === 'InputMap') {
          if (isString(node.args[0])) names.add(node.args[0].value); else dynamic = true;
        }
        else if (node.type === 'Literal' && node.kind === 'string' && typeof node.value === 'string' && node.value.startsWith('input/')) names.add(node.value.slice(6)); // ProjectSettings.set_setting("input/x", ...)
        forEachChild(node, visit);
      };
      for (const stmt of file.ast.body) visit(stmt);
    }
    return { names, dynamic };
  });
}

defineRule({
  id: 'R002',
  needsProject: true,
  needsConfig: true,
  family: 'R',
  title: 'Input action that is not defined',
  severity: 'error',
  confidence: 'high',
  tier: 'manual',
  summary: 'An action name passed to Input or to an InputEvent that is not in the input map, not a built-in ui_ action and not added with InputMap.add_action.',
  why: 'The game asks for an action the input map does not have. Godot prints "The InputMap action ... doesn\'t exist" and reports the action as never pressed, so the control does nothing.',
  check(ctx, rule) {
    const { file } = ctx;
    if (file.thirdParty) return;
    const actions = knownActions(ctx.scan);
    if (actions.dynamic) return;
    for (const call of ctx.nodes('Call')) {
      const c = calleeOf(call);
      if (!c.name || !c.recv) continue;
      let positions = null;
      if (c.recv.type === 'Name' && c.recv.name === 'Input' && INPUT_CALLS.has(c.name)) positions = INPUT_CALLS.get(c.name);
      else if (EVENT_CALLS.has(c.name) && isInputEvent(ctx, c.recv)) positions = EVENT_CALLS.get(c.name);
      if (!positions) continue;
      for (const i of positions) {
        const arg = call.args[i];
        if (!isString(arg) || arg.kind === 'nodepath') continue;
        const name = arg.value;
        if (!name || actions.names.has(name)) continue;
        // Most ui_* actions predate the project. This one appeared in 4.8, so a
        // project targeting an older engine must still supply its own binding.
        if (name.startsWith('ui_')) {
          if (name !== 'ui_toggle_fullscreen' || ctx.facts.resolve('ProjectSettings', `input/${name}`)) continue;
          if (ctx.nodes('Call').some((n) => n._fn === call._fn && n.s < call.s && n.callee.obj?.name === 'InputMap'
            && n.callee.name === 'has_action' && n.args[0]?.value === name)) continue;
          ctx.report(rule, {
            node: arg,
            message: `Godot ${ctx.target.label} has no built-in \`${name}\` action. It arrived in 4.8 and this project does not define it.`,
            fix: { tier: 'manual', note: 'Use the existing fullscreen action or add one in Project Settings > Input Map. On this version the script must also change the window mode.' },
            facts: { action: name, addedIn: '4.8' },
          });
          continue;
        }
        const defined = [...actions.names];
        const near = strongMatch(name, defined);
        const edit = near ? replaceContent(ctx, arg, near) : null;
        const others = nearest(name, defined, { limit: 3 });
        ctx.report(rule, {
          node: arg,
          message: `The input action \`${name}\` is not defined. ${defined.length ? `The input map has ${joinList(defined.slice(0, 6).map(backtick))}${defined.length > 6 ? ' and more' : ''}.` : 'The input map is empty.'}${near ? '' : others.length ? ` Closest: ${joinList(others.map(backtick), 'or')}.` : ''}`,
          fix: {
            tier: edit ? 'review' : 'manual',
            note: edit ? `Use ${backtick(near)}.` : `Add \`${name}\` under [input] in project.godot (the skill's references/domains/input.md has the lines and the key codes), or in the editor: Project > Project Settings > Input Map, type \`${name}\` in "Add New Action", press Add, then use "+" to give it a key. Use the key the user named, and ask when it is a guess.`,
            edits: edit ? [edit] : undefined,
          },
          facts: { action: name },
        });
      }
    }
  },
});

