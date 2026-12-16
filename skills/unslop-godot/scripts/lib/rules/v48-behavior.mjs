// Both scripts still load. Compare tools/probes/world-callbacks.gd (4.7.2 calls both
// methods, 4.8 calls neither) and tools/probes/script-class.mjs (ClassDB changes
// from true to false, while the registered script's own check stays true).
import { annotateFile } from '../analysis/infer.mjs';
import { compareVersions } from '../facts.mjs';
import { defineRule } from './registry.mjs';
import { backtick, classDocsUrl, docsUrl } from './util.mjs';

const upgrade = docsUrl('4.8', 'tutorials/migrating/upgrading_to_godot_4.8.html#behavior-changes');
const applies = (ctx) => !ctx.project.config.isGodot3 && compareVersions(ctx.facts.answeredFor, '4.8') >= 0;
const notifications = new Map([
  ['_enter_world', 'NOTIFICATION_ENTER_WORLD'],
  ['_exit_world', 'NOTIFICATION_EXIT_WORLD'],
]);

// `call_deferred("_enter_world")`, `node.call(...)` and `Callable(node, ...)`.
function namedReceiver(literal) {
  const call = literal._p;
  if (call?.type !== 'Call') return null;
  const { callee, args } = call;
  if (callee.name === 'Callable' && args[1] === literal) return args[0]._t?.model;
  if (args[0] !== literal || !['call', 'callv', 'call_deferred', 'rpc'].includes(callee.name)) return null;
  return callee.type === 'Name' ? literal._cls : callee.obj?._t?.model;
}

// A script may already forward the notification to the old function, use it as a
// Callable or wire it up in a scene. Resolve the actual declaration so a helper
// on one node does not hide a broken callback on another. Include unselected callers.
function explicitUses(scan) {
  const used = new Set();
  const { project, resolver } = scan;
  for (const file of project.ownScripts()) {
    if (!/_(enter|exit)_world/.test(file.src)) continue;
    annotateFile(file, resolver);
    const ctx = scan.context(file);
    for (const n of ctx.index.all) {
      if (n.type === 'Literal' && notifications.has(n.value)) {
        const receiver = namedReceiver(n);
        if (receiver) used.add(resolver.lookupMember(receiver, n.value).node);
      } else if (notifications.has(n.name)) {
        const hit = n._ref?.hit ?? n._hit;
        if (hit?.kind === 'func') used.add(hit.node);
      }
    }
  }
  for (const scene of project.ownScenes()) {
    if (!scene.isScene) continue;
    for (const { method, to } of scene.parsed.connections) {
      if (!notifications.has(method)) continue;
      const { root } = project.trees.tree(scene.res);
      const target = root && project.trees.resolve(root, to).node;
      const script = project.scripts.get(target?.scriptRes);
      if (script) used.add(resolver.lookupMember(script.model, method).node);
    }
  }
  return used;
}

defineRule({
  id: 'V014',
  family: 'V',
  title: 'Node3D world callback that stopped running in Godot 4.8',
  severity: 'warning',
  confidence: 'medium',
  tier: 'manual',
  summary: 'A Node3D script declares _enter_world() or _exit_world() and appears to rely on Godot to call it.',
  why: 'Godot 4.8 still loads the script, but entering or leaving a 3D world no longer calls these methods. Setup or cleanup can silently stop running. The world notifications still arrive.\n\nIn Godot 4.7.2 and 4.8 a Node3D added to the root and removed again received both notifications. Only 4.7.2 also called the two methods. A function used explicitly can be a helper. Calls built from strings at runtime may be invisible here.',
  check(ctx, rule) {
    if (!applies(ctx)) return;
    for (const fn of ctx.nodes('FuncDecl')) {
      const notification = notifications.get(fn.name);
      if (!notification || fn.isStatic || fn.bodiless || fn.params.length || !fn.nameTok) continue;
      const { native, complete, models } = ctx.resolver.chain(fn._cls);
      if (!complete || !native || !ctx.facts.isSubclassOf(native, 'Node3D')) continue;
      const used = ctx.scan.memo('V014:uses', () => explicitUses(ctx.scan));
      if (models.some((m) => m.funcs.has(fn.name) && used.has(m.funcs.get(fn.name)))) continue;
      const method = backtick(`${fn.name}()`);
      // Godot runs _notification on every inherited script. Forwarding at two levels
      // calls the same override twice. Let the first declaration dispatch to children.
      const base = models.findLast((m) => m.funcs.has(fn.name));
      const dispatchIn = base && base !== fn._cls ? base.name ?? base.className ?? base.path : null;
      const note = dispatchIn
        ? `Handle ${backtick(notification)} once in ${backtick(dispatchIn)}. Calling ${method} there from \`_notification(what)\` reaches this override. Forwarding again here runs it twice.`
        : `In this class's \`func _notification(what: int) -> void:\`, call ${method} when \`what == ${notification}\`. Keep any existing notification handlers.`;
      ctx.report(rule, {
        node: fn.nameTok,
        message: `Godot 4.8 stopped calling ${method} on ${backtick(native)} nodes. This function needs an explicit caller.`,
        fix: { note: note + ' If this code also runs on 4.7, rename the old callback and its overrides to avoid running twice.' },
        facts: { changedIn: '4.8', callback: fn.name, native, notification, dispatchIn },
        docs: [upgrade, classDocsUrl(ctx.target, 'Node3D', `class-node3d-constant-${notification.toLowerCase().replaceAll('_', '-')}`)],
      });
    }
  },
});

// Follow a resolved local, member or qualified constant only as far as a literal.
// Mutable variables and constructed names may select an engine class at runtime.
function scriptName(arg) {
  const decl = arg._ref?.decl ?? arg._ref?.hit?.node ?? arg._hit?.node;
  const value = decl?.isConst ? decl.init : arg;
  return value?.type === 'Literal' && (value.kind === 'string' || value.kind === 'stringname') ? value.value : null;
}

defineRule({
  id: 'V016',
  family: 'V',
  title: 'ClassDB.can_instantiate() asked about a global script class',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  summary: 'ClassDB.can_instantiate() receives the name of a class_name script. Since Godot 4.8 this returns false even for a script that can be instantiated.',
  why: 'Godot 4.8 removed global script classes from this ClassDB check. A factory can reject every script class it knows how to create. Registration and the ability to instantiate a script are separate questions.\n\nFor a registered RefCounted script, Godot 4.7.2 returned true. Godot 4.8 printed "Cannot get class" and returned false. Both versions listed the script in ProjectSettings.get_global_class_list() and returned true from Script.can_instantiate().',
  check(ctx, rule) {
    if (!applies(ctx) || !ctx.project.classNames.size) return;
    for (const { callee, args } of ctx.nodes('Call')) {
      if (callee.type !== 'Attr' || callee.name !== 'can_instantiate' || args.length !== 1) continue;
      if (callee._hit?.source !== 'native' || callee._hit.owner !== 'ClassDB') continue;
      const name = scriptName(args[0]);
      const script = name && ctx.project.globalClass(name);
      if (!script || ctx.facts.hasClass(name) || ctx.project.autoloads.has(name)) continue;
      ctx.report(rule, {
        node: args[0],
        message: `${backtick(script.rel)} declares \`class_name ${name}\`. Since Godot 4.8, \`ClassDB.can_instantiate()\` returns false for that name.`,
        fix: { note: `For registration, look for \`entry["class"] == &"${name}"\` in \`ProjectSettings.get_global_class_list()\`. To test the script itself, use \`var script_type: Script = ${name}\` then \`script_type.can_instantiate()\`.` },
        facts: { changedIn: '4.8', className: name, script: script.rel },
        docs: [upgrade, classDocsUrl(ctx.target, 'ProjectSettings', 'class-projectsettings-method-get-global-class-list'), classDocsUrl(ctx.target, 'Script', 'class-script-method-can-instantiate')],
      });
    }
  },
});
