// K001: a resource that every copy of a scene shares, changed through one copy.
//
// A resource a scene file writes (a shape or material built into the scene, or a .tres the scene
// points to) is made once, and every copy of the scene gets that same object. Measured on 4.2.2 and
// 4.7.2 (tools/probes/shared-resource.gd): two copies of a packed scene had one shape object and
// one material object, a change made through one copy was seen through the other, and the same held
// when the material was a .tres file. With resource_local_to_scene on (also when it is saved in the
// .tres) or with duplicate() in each copy, the other copy stayed as it was.
//
// The rule needs the scene files to say that the object is shared: the same resource in two copies of
// the node, or a scene that the project makes copies of from code. It stays quiet when the resource is
// local to the scene, when the script (or any other script) replaces the resource, and in setup code
// that writes a constant, which every copy writes the same way.

import { forEachChild } from '../gdscript/parser.mjs';
import { resolveResPath } from '../project/res-path.mjs';
import { resourceBehind } from '../project/resources.mjs';
import { propertyOf } from '../project/scene-tree.mjs';
import { defineRule } from './registry.mjs';
import { backtick, calleeOf, classDocsUrl, declarationFor, docsUrl, isTestFile, joinList, livePlacesOf, nodePathOf } from './util.mjs';

/** Functions that run once when a copy is made: a value every copy writes the same way does no harm there. */
const SETUP = new Set(['_init', '_ready', '_enter_tree']);

/** Methods that change a resource without an assignment. */
const MUTATORS = new Set(['set_shader_parameter']);

const VALUE_TYPES = /^(?:Vector[234]i?|Color|Rect2i?|Transform[23]D|Basis|Quaternion|Plane|AABB|Projection|NodePath|StringName)$/;

const isSelf = (e) => e?.type === 'Self';
const unwrap = (e) => {
  let x = e;
  while (x?.type === 'As') x = x.value;
  return x;
};
const isExported = (v) => (v.annotations ?? []).some((a) => a.name.startsWith('@export'));
const sceneName = (res) => res.slice(res.lastIndexOf('/') + 1);

/** True when the value is the same in every copy: a literal, a constant of the class, or a value built from those. */
function isConstant(ctx, e) {
  if (!e) return false;
  switch (e.type) {
    case 'Literal': return true;
    case 'Unary': return isConstant(ctx, e.arg);
    case 'Binary': return isConstant(ctx, e.left) && isConstant(ctx, e.right);
    case 'Name': return ctx.model.consts.has(e.name);
    case 'Attr': return e.obj.type === 'Name' && /^[A-Z]/.test(e.obj.name) && !ctx.model.vars.has(e.obj.name) && !ctx.model.consts.has(e.obj.name);
    case 'Call': return e.callee.type === 'Name' && VALUE_TYPES.test(e.callee.name) && e.args.every((a) => isConstant(ctx, a));
    case 'ArrayLit': return e.items.every((a) => isConstant(ctx, a));
    default: return false;
  }
}

/** Is a type annotation (`_t`) a resource: a script class built on `Resource`, or an engine class that is one? */
function isResourceType(ctx, t) {
  if (t?.k !== 'inst' || t.weak) return false;
  let native = t.name;
  if (t.model) {
    const chain = ctx.resolver.chain(t.model);
    if (!chain.complete) return false;
    native = chain.native;
  }
  return !!native && (native === 'Resource' || ctx.facts.isSubclassOf(native, 'Resource'));
}

/** Does anything in this script write to the variable `name` (other than declaring it)? */
function assignsName(ctx, name) {
  return ctx.nodes('Assign').some((a) => (a.target.type === 'Name' && a.target.name === name) || (a.target.type === 'Attr' && isSelf(a.target.obj) && a.target.name === name));
}

/** The node a receiver belongs to, as `{ path }` (`$Sprite2D`, `get_node("A/B")`, a variable set from one) or `{ ref }` (an exported variable the inspector fills in). */
function holderOf(ctx, obj) {
  const path = nodePathOf(ctx, obj);
  if (path !== null) return { path };
  const e = unwrap(obj);
  if (e.type === 'Name' && !declarationFor(e, e.name)) {
    const v = ctx.model.vars.get(e.name);
    if (v && isExported(v) && !v.init) return { ref: e.name };
  }
  return null;
}

const sameHolder = (a, b) => (a.ref ?? null) === (b.ref ?? null) && (a.path ?? null) === (b.path ?? null);

/** A property of the script's own node (`material`, `self.shape`) or an exported resource variable. */
function memberSource(ctx, name, node, depth) {
  const v = ctx.model.vars.get(name);
  if (v) {
    if (isExported(v)) return isResourceType(ctx, node._t) ? { kind: 'export', name, text: name, typeName: node._t.name, model: node._t.model ?? null } : null;
    if (depth > 0 || !v.init || v.isConst || v.isStatic || assignsName(ctx, name)) return null;
    const inner = sourceOf(ctx, v.init, 1); // @onready var mat := $Sprite2D.material
    return inner && { ...inner, alias: name, member: true };
  }
  if (ctx.model.consts.has(name) || ctx.model.funcs.has(name) || ctx.model.signals.has(name)) return null;
  const hit = ctx.resolver.lookupMember(ctx.model, name);
  return hit.source === 'native' && hit.kind === 'property' ? { kind: 'prop', path: null, ref: null, prop: name, text: name } : null;
}

/**
 * What a receiver stands for when it is a resource that a node holds or the script exports:
 * `{ kind: 'prop', path | ref, prop, text }` for a property of a node, `{ kind: 'export', name, text }`
 * for an exported resource variable. `depth` limits aliases (`var mat = $Sprite2D.material`) to one step.
 */
function sourceOf(ctx, recv, depth = 0) {
  const e = unwrap(recv);
  if (e.type === 'Name') {
    const local = declarationFor(e, e.name);
    if (local) {
      const d = local.decl;
      if (depth > 0 || d.type !== 'VarDecl' || !d.init || assignsName(ctx, e.name)) return null;
      const inner = sourceOf(ctx, d.init, 1);
      return inner && { ...inner, alias: e.name };
    }
    return memberSource(ctx, e.name, e, depth);
  }
  if (e.type !== 'Attr') return null;
  if (isSelf(e.obj)) return memberSource(ctx, e.name, e, depth);
  const holder = holderOf(ctx, e.obj);
  return holder && { kind: 'prop', path: holder.path ?? null, ref: holder.ref ?? null, prop: e.name, text: ctx.text(e) };
}

const keyOf = (s) => (s.kind === 'export' ? `export:${s.name}` : `prop:${s.ref ?? s.path ?? ''}:${s.prop}`);

/** What a statement changes through a receiver: `{ node, recv, field, method }`, or null. */
function mutationOf(node) {
  if (node.type === 'Assign') {
    let t = node.target;
    if (t.type === 'Index') t = t.obj; // stats.items[i] = x changes the array the resource holds
    return t.type === 'Attr' ? { node, recv: t.obj, field: t.name, method: null } : null;
  }
  const c = calleeOf(node);
  return c.recv && MUTATORS.has(c.name) ? { node, recv: c.recv, field: null, method: c.name } : null;
}

/** The value a mutation writes, for judging whether every copy writes the same one. */
function writtenValue(m) {
  if (m.node.type === 'Assign') return m.node.value;
  return m.node.args[1];
}

/** True when this script replaces the resource somewhere (any assignment to the property or the variable, `set_x()`, `set("x", ...)`). */
function replacedHere(ctx, source) {
  const prop = source.kind === 'export' ? source.name : source.prop;
  for (const a of ctx.nodes('Assign')) {
    const t = a.target;
    if (source.kind === 'export' || (source.path === null && !source.ref)) {
      if ((t.type === 'Name' && t.name === prop && !declarationFor(t, prop) && !ctx.model.vars.has(prop)) || (t.type === 'Attr' && isSelf(t.obj) && t.name === prop)) return true;
      if (source.kind === 'export' && t.type === 'Name' && t.name === prop && !declarationFor(t, prop)) return true;
      continue;
    }
    if (t.type === 'Attr' && t.name === prop) {
      const holder = holderOf(ctx, t.obj);
      if (holder && sameHolder(holder, source)) return true;
    }
  }
  for (const c of ctx.nodes('Call')) {
    const name = calleeOf(c).name;
    if (name === `set_${prop}` || (name === 'set' && c.args[0]?.type === 'Literal' && c.args[0].value === prop)) return true;
  }
  return false;
}

/** True when another script assigns a property of this name: someone manages the resource per copy from outside. */
function replacedElsewhere(ctx, source) {
  const prop = source.kind === 'export' ? source.name : source.prop;
  const memo = ctx.scan.memo('k001-assigned', () => new Map());
  if (!memo.has(prop)) {
    const files = new Set();
    for (const file of ctx.project.scripts.values()) {
      if (!file.src.includes(prop)) continue;
      const visit = (n) => {
        if (n.type === 'Assign' && n.target.type === 'Attr' && n.target.name === prop) files.add(file);
        forEachChild(n, visit);
      };
      for (const stmt of file.ast.body) visit(stmt);
    }
    memo.set(prop, files);
  }
  return [...memo.get(prop)].some((f) => f !== ctx.file);
}

/** The scene a receiver of `instantiate()` stands for: `preload("res://a.tscn")`, `load(...)`, or a variable or constant set from one. */
function sceneOf(fctx, e, depth = 0) {
  const x = unwrap(e);
  const { project, file } = fctx;
  const place = (text) => {
    const res = text.startsWith('uid://') ? project.assets.uidTarget(text) : resolveResPath(file.res, text);
    return res && project.scenes.get(res)?.isScene ? res : null;
  };
  if (x.type === 'Call') {
    const c = calleeOf(x);
    if ((c.name !== 'preload' && c.name !== 'load') || c.recv || x.args.length !== 1) return null;
    const a = unwrap(x.args[0]);
    if (a.type === 'Literal' && a.kind === 'string') return place(a.value);
    if (a.type === 'Name' && depth < 2) {
      const decl = fctx.model.consts.get(a.name) ?? fctx.model.vars.get(a.name);
      const init = unwrap(decl?.init);
      if (init?.type === 'Literal' && init.kind === 'string') return place(init.value);
    }
    return null;
  }
  if (x.type === 'Name' && depth < 2) {
    const local = declarationFor(x, x.name);
    const decl = local ? local.decl : fctx.model.consts.get(x.name) ?? fctx.model.vars.get(x.name);
    return decl?.type === 'VarDecl' && decl.init ? sceneOf(fctx, decl.init, depth + 1) : null;
  }
  return null;
}

/** Functions that run again and again, or that say they make things: a scene copied there is copied many times. */
const REPEATED = /^(?:_process|_physics_process|_input|_unhandled_input|_unhandled_key_input|_on_\w+|on_\w+)$|spawn|shoot|fire|create|drop|emit|launch|throw|summon|generate|(?:^|_)(?:add|make)(?:_|$)/i;

/** How often an `instantiate()` call runs: 'loop' inside a loop, 'repeated' in a callback or a function that spawns, else null (a level that loads once is not "many copies"). */
function repeatOf(call) {
  for (let n = call._p; n; n = n._p) {
    if (n.type === 'For' || n.type === 'While') return 'loop';
    if (n.type === 'FuncDecl') break;
  }
  if (call._lambda) return 'repeated';
  return REPEATED.test(call._fn?.name ?? '') ? 'repeated' : null;
}

/**
 * The scenes the project copies again and again from code: `Map(res -> { where: "main.gd:22", repeat })`. A
 * scene counts when an `instantiate()` on it sits in a loop, in a callback, or in a function made to spawn
 * things; the scene is found from `preload("res://a.tscn")`, a variable or constant set from it, or an
 * exported PackedScene variable that a scene fills in.
 */
function spawnedScenes(ctx) {
  return ctx.scan.memo('spawned-scenes', () => {
    const { project } = ctx;
    const out = new Map();
    const note = (res, where, repeat) => { if (!out.has(res) || (repeat === 'loop' && out.get(res).repeat !== 'loop')) out.set(res, { where, repeat }); };
    for (const file of project.scripts.values()) {
      if (file.thirdParty || !file.src.includes('instantiate')) continue;
      const fctx = ctx.scan.context(file);
      for (const call of fctx.nodes('Call')) {
        const c = calleeOf(call);
        const repeat = c.name === 'instantiate' && c.recv ? repeatOf(call) : null;
        if (!repeat) continue;
        const where = `${file.rel}:${file.position(call.s).line}`;
        const res = sceneOf(fctx, c.recv);
        if (res) { note(res, where, repeat); continue; }
        const recv = unwrap(c.recv);
        const v = recv.type === 'Name' && !declarationFor(recv, recv.name) ? file.model.vars.get(recv.name) : null;
        if (!v || !isExported(v) || v.init) continue;
        for (const a of project.trees.attachments(file.res)) { // @export var enemy_scene: PackedScene, filled in a scene
          const given = propertyOf(a.node, recv.name);
          const id = given && /^ExtResource\(\s*"([^"]+)"\s*\)$/.exec(given.raw.trim())?.[1];
          const ext = id ? project.scenes.get(given.scene)?.parsed.extResources.get(id) : null;
          if (ext?.type === 'PackedScene' && ext.path) note(ext.path, where, repeat);
        }
      }
    }
    return out;
  });
}

/** The code or scene that makes copies of the scene this place belongs to, or null. */
function spawnerOf(ctx, place) {
  const spawned = spawnedScenes(ctx);
  const candidates = [place.node.scriptScene, place.root.sceneRes];
  for (let n = place.node; n; n = n.parent) candidates.push(n.instanceOf);
  for (const res of candidates) if (res && spawned.has(res)) return { scene: res, ...spawned.get(res) };
  return null;
}

/** The copies of this script's node that hold the resource a source stands for, each with the object it gets. */
function holdings(ctx, source) {
  const { project, facts } = ctx;
  const out = [];
  for (const place of livePlacesOf(ctx, ctx.file)) {
    let holder = place.node;
    if (source.kind === 'prop' && (source.path !== null || source.ref)) {
      let path = source.path;
      if (source.ref) {
        const given = propertyOf(place.node, source.ref);
        path = given ? /^NodePath\(\s*"([^"]*)"\s*\)$/.exec(given.raw.trim())?.[1] ?? null : null;
      }
      if (path === null) continue;
      const hit = project.trees.resolve(place.node, path);
      if (!hit.node) continue;
      holder = hit.node;
    }
    const prop = source.kind === 'export' ? source.name : source.prop;
    if (source.kind === 'prop') {
      const info = holder.type ? facts.resolve(holder.type, prop) : null;
      if (info?.kind !== 'property' || !(info.type === 'Resource' || facts.isSubclassOf(info.type, 'Resource'))) continue;
    }
    const given = propertyOf(holder, prop);
    if (!given) continue;
    const res = resourceBehind(project, given.scene, given.raw);
    if (!res || res.local !== false) continue; // not a resource, local to the scene, or a file that cannot be read
    out.push({ place, holder, res });
  }
  return out;
}

/**
 * What the scene files say about sharing: `{ copies, res, spawner, together }` when the object is shared, else null.
 * `together` is true when two of the copies sit in one scene, so they live at the same time.
 */
function sharing(ctx, source) {
  const held = holdings(ctx, source);
  const groups = new Map();
  for (const h of held) groups.set(h.res.key, [...(groups.get(h.res.key) ?? []), h]);
  const biggest = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  if (biggest?.length >= 2) {
    const rooms = new Map();
    for (const h of biggest) rooms.set(h.place.root, [...(rooms.get(h.place.root) ?? []), h]);
    const room = [...rooms.values()].sort((a, b) => b.length - a.length)[0];
    return room.length >= 2 ? { copies: room, res: room[0].res, spawner: null, together: true } : { copies: biggest, res: biggest[0].res, spawner: null, together: false };
  }
  for (const h of held) {
    const spawner = spawnerOf(ctx, h.place);
    if (spawner) return { copies: [h], res: h.res, spawner, together: false };
  }
  return null;
}

/** Can this mutation be done to the resource the scene gives? Unknown fields and methods are left alone. */
function fitsResource(ctx, m, res) {
  if (!res.type || (res.type === 'Resource' && res.className)) return true; // a custom resource: its fields are its script's
  if (m.method) return res.type === 'ShaderMaterial';
  const info = ctx.facts.resolve(res.type, m.field);
  return info?.kind === 'property';
}

const hosts = (copies) => [...new Set(copies.map((c) => sceneName(c.place.root.sceneRes)))];

function describe(ctx, source, m, found) {
  const { res, copies, spawner } = found;
  const what = res.className ?? res.type ?? 'resource';
  const text = backtick(source.text);
  const change = m.method ? backtick(`${m.method}()`) : backtick(`${ctx.text(m.node.target)} ${m.node.op} …`);
  const home = sceneName(copies[0].place.node.scriptScene ?? copies[0].place.root.sceneRes);
  if (spawner) {
    return `${text} is one ${backtick(what)} that every copy of ${backtick(home)} uses, and ${backtick(spawner.where)} copies that scene ${spawner.repeat === 'loop' ? 'in a loop' : 'again and again'}, so ${change} here changes it for all of them, not just this one.`;
  }
  const n = copies.length;
  const where = hosts(copies);
  const all = n === 2 ? 'both' : `all ${n}`;
  const copiesOf = home === where[0] && where.length === 1 ? `this node in ${backtick(home)}` : `${backtick(home)} in ${joinList(where.map(backtick))}`;
  const tail = found.together ? 'so' : 'and what one scene changes the next one meets (the object stays loaded), so';
  return `${text} is one ${backtick(what)} that ${all} copies of ${copiesOf} use, ${tail} ${change} here changes it for every copy, not just this one.`;
}

function advice(source, found) {
  const what = found.res.className ?? found.res.type ?? 'resource';
  if (source.kind === 'export') {
    return `Give each copy its own ${what}: turn on Local to Scene for the resource in the Inspector (\`resource_local_to_scene\`), or write ${backtick(`${source.name} = ${source.name}.duplicate()`)} in \`_ready()\`. If the resource is only meant to hold settings, keep the numbers that change on the node (\`var health := ${source.name}.max_health\`) and leave the resource alone.`;
  }
  const again = source.member ? ` ${backtick(source.alias)} is filled in before \`_ready()\` runs, so set it again after the copy is made: ${backtick(`${source.alias} = ${source.text}`)}.` : '';
  return `Give each copy its own ${what}: turn on Local to Scene for it in the Inspector (\`resource_local_to_scene\`), or write ${backtick(`${source.text} = ${source.text}.duplicate()`)} in \`_ready()\` before the first change. \`duplicate()\` makes a copy that belongs to this node alone.${again}`;
}

defineRule({
  id: 'K001',
  family: 'K',
  title: 'A resource that every copy of a scene shares is changed through one copy',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  languages: ['gdscript', 'scene'],
  needsProject: true,
  summary: 'A script changes a resource its node gets from a scene (`$Sprite2D.material.set_shader_parameter(...)`, `$CollisionShape2D.shape.size = ...`, `stats.health -= 1` on an exported resource) while every copy of that scene uses the same resource object: the change shows on all copies.',
  why: 'A resource that a scene file writes (a shape or material built into the scene, or a `.tres` the scene points to) is made once, and every copy of the scene gets that same object. Changing it through one copy changes it for all of them: one enemy flashes and every enemy flashes, one shape grows and every shape grows, one goblin loses health and every goblin does. Measured on 4.2 and 4.7: two copies of a packed scene had the same shape object and the same material object, a change made through one was seen through the other, and the same held when the material lived in a `.tres` file. With Local to Scene turned on for the resource (`resource_local_to_scene`, saved in the `.tres` when the resource is a file) or with `duplicate()` in each copy, the other copy stayed as it was. The rule speaks only when the scene files show the sharing (the same resource in two copies of the node, or a scene the project makes copies of from code) and nothing in the project replaces the resource. An exported resource that several scripts use on purpose, as shared game state, is a design and not a bug; the rule skips resources that declare signals.',
  check(ctx, rule) {
    if (ctx.project.config.isGodot3 || ctx.project.loose || isTestFile(ctx.file.rel) || ctx.model.flags.tool) return;
    const groups = new Map();
    const nodes = [...ctx.nodes('Assign'), ...ctx.nodes('Call')].sort((a, b) => a.s - b.s);
    for (const node of nodes) {
      if (node._cls !== ctx.model || !node._fn) continue;
      const m = mutationOf(node);
      if (!m) continue;
      const source = sourceOf(ctx, m.recv);
      if (!source) continue;
      const key = keyOf(source);
      if (!groups.has(key)) groups.set(key, { source, sites: [] });
      groups.get(key).sites.push(m);
    }
    for (const { source, sites } of groups.values()) {
      const live = sites.filter((m) => !(SETUP.has(m.node._fn.name) && !m.node._lambda && isConstant(ctx, writtenValue(m))));
      if (!live.length || replacedHere(ctx, source) || replacedElsewhere(ctx, source)) continue;
      const found = sharing(ctx, source);
      if (!found) continue;
      const first = live.find((m) => fitsResource(ctx, m, found.res));
      if (!first) continue;
      if (source.kind === 'export' && (sharedState(ctx, source) || sharedAcrossScripts(ctx, source, found.res))) continue;
      const others = live.filter((m) => m !== first).map((m) => ctx.file.position(m.node.s).line);
      const more = others.length ? ` The same resource is changed on line${others.length > 1 ? 's' : ''} ${joinList(others.map(String))}.` : '';
      ctx.report(rule, {
        s: first.node.s, e: first.node.e,
        message: describe(ctx, source, first, found) + more,
        fix: { tier: 'manual', note: advice(source, found) },
        confidence: found.together && source.kind === 'prop' ? 'high' : 'medium',
        facts: { resource: source.text, type: found.res.className ?? found.res.type, copies: found.copies.length, shared: found.res.path },
        docs: [classDocsUrl(ctx.target, 'Resource', 'class-resource-property-resource-local-to-scene'), docsUrl(ctx.target, 'tutorials/scripting/resources.html')],
      });
    }
  },
});

/** An exported resource whose script declares signals is shared state on purpose (the HUD listens to it). */
function sharedState(ctx, source) {
  const script = source.model?.path ? ctx.project.scripts.get(source.model.path) : null;
  return !!script && script.model.signals.size > 0;
}

/** True when another script exports the same kind of resource and a scene gives it this very resource: they share it to talk to each other. */
function sharedAcrossScripts(ctx, source, found) {
  const { project } = ctx;
  for (const file of project.scripts.values()) {
    if (file === ctx.file || file.thirdParty) continue;
    for (const v of file.model.vars.values()) {
      if (v.typeRef?.name !== source.typeName) continue;
      for (const a of project.trees.attachments(file.res)) {
        const given = propertyOf(a.node, v.name);
        const res = given && resourceBehind(project, given.scene, given.raw);
        if (res?.key === found.key) return true;
      }
    }
  }
  return false;
}
