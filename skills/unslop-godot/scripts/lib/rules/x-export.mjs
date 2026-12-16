// The build a store page promises. Steam's review guide asks for a build that launches, keeps its
// assets readable without unpacking, lets the player quit, and saves where the cloud can sync it.
// Every check here reads the project itself: export_presets.cfg, the close-request handling, the
// paths the game writes to, and the code that only works inside the editor.

import { join } from 'node:path';
import { defineRule } from './registry.mjs';
import { parseConfig } from '../project/godot-config.mjs';
import { TextFile } from '../project/text-file.mjs';
import { some, docsUrl, classDocsUrl, backtick, receiverOf, declarationFor } from './util.mjs';

/** Sections of `export_presets.cfg` are `preset.0` (name and platform) and `preset.0.options`. */
const PRESET_OPTIONS = /^preset\.\d+\.options$/;

/** Options that put the game's data where a store's updater cannot patch it in pieces. */
const PACKING = [
  ['binary_format/embed_pck', 'embeds the game data in the executable'],
  ['encrypt_pck', 'encrypts the game data'],
  ['encrypt_directory', 'encrypts the game data'],
];

const isTrue = (entry) => entry?.raw.trim() === 'true';

const bareName = (entry) => (entry ? entry.raw.replace(/^"|"$/g, '') : 'a preset');

/** The whole line an option sits on, the way P003 points at a project setting. */
function lineRange(file, line) {
  return { s: file.lineStarts[line - 1], e: file.lineStarts[line] ?? file.src.length };
}

defineRule({
  id: 'X011',
  family: 'X',
  title: 'The export packs or encrypts the game data',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  summary: 'An export preset embeds or encrypts the .pck, which makes every update a full download and turns the game into one large executable.',
  why: `"Embed PCK" appends the data to the executable, so the game is a single large file that a store cannot patch in pieces. Encrypting the .pck or its directory does the same and protects nothing: the key ships inside the game. Steam's review guide asks for assets the game reads without unpacking first, and warns that encrypted assets make every update large. A plain .pck next to the executable is the shape a store expects.`,
  detail: `Steam's guide names roughly 2 GB as the point where a single executable is a problem. Both options live in export_presets.cfg under preset.N.options, so the fix is in Project > Export, not in code.`,
  needsProject: true,
  checkProject(scan, rule) {
    const project = scan.project;
    const rel = 'export_presets.cfg';
    if (!project.assets.hasFile(`res://${rel}`)) return;
    const loaded = scan.memo('X011:presets', () => {
      let src;
      try { src = project.readText(join(project.root, rel)); } catch { return null; }
      return { file: new TextFile(project, join(project.root, rel), src, { rel }), cfg: parseConfig(src) };
    });
    if (!loaded) return;
    const found = [];
    for (const [section, entries] of loaded.cfg.sections) {
      if (!PRESET_OPTIONS.test(section)) continue;
      const preset = section.slice(0, section.lastIndexOf('.'));
      const name = bareName(loaded.cfg.sections.get(preset)?.get('name'));
      for (const [key, what] of PACKING) {
        const entry = entries.get(key);
        if (isTrue(entry)) found.push({ name, what, key, entry });
      }
    }
    if (!found.length) return;
    const ctx = scan.context(loaded.file);
    for (const site of found) {
      const range = lineRange(loaded.file, site.entry.line);
      ctx.report(rule, {
        s: range.s,
        e: range.e,
        message: `The ${backtick(site.name)} preset ${site.what}. Ship a plain .pck beside the executable: a store patches what you ship, and a packed or encrypted build makes every update a full download.`,
        fix: {
          tier: 'manual',
          note: `In Project > Export, open ${backtick(site.name)} and turn off ${site.key === 'binary_format/embed_pck' ? '"Embed PCK"' : '"Encrypt"'} under Resources, then export again. That option is ${backtick(site.key)} in export_presets.cfg, which the fixer does not rewrite.`,
        },
        facts: { preset: site.name, option: site.key },
        docs: [docsUrl(scan.project.facts.target, 'tutorials/export/exporting_projects.html'), docsUrl(scan.project.facts.target, 'tutorials/export/exporting_pcks.html')],
      });
    }
  },
});

defineRule({
  id: 'X012',
  family: 'X',
  title: 'The window close button no longer quits',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  summary: 'Something sets auto_accept_quit to false, and no script handles NOTIFICATION_WM_CLOSE_REQUEST, so closing the window does nothing.',
  why: `Godot quits when the player closes the window. Setting \`auto_accept_quit = false\` (or \`set_auto_accept_quit(false)\`) turns that off so a script can ask "save first?" in \`_notification(what)\` when \`what == NOTIFICATION_WM_CLOSE_REQUEST\`. With nothing handling it the close button does nothing, and the only way out is a kill. Steam's review guide tests that a player can quit from an in-game menu, so that build fails review.`,
  needsProject: true,
  checkProject(scan, rule, files) {
    const handled = scan.memo('X012:close-request', () => scan.project.ownScripts().some((file) => file.src.includes('NOTIFICATION_WM_CLOSE_REQUEST')));
    if (handled) return;
    for (const file of files) {
      const ctx = scan.context(file);
      const sites = [];
      for (const node of ctx.nodes('Assign')) {
        const target = node.target;
        if (target?.type !== 'Attr' || target.name !== 'auto_accept_quit') continue;
        if (node.value?.type === 'Literal' && node.value.raw === 'false') sites.push(node);
      }
      for (const node of ctx.nodes('Call')) {
        const callee = node.callee;
        if (callee?.type !== 'Attr' || callee.name !== 'set_auto_accept_quit') continue;
        const arg = node.args[0];
        if (node.args.length === 1 && arg?.type === 'Literal' && arg.raw === 'false') sites.push(node);
      }
      for (const site of sites) {
        ctx.report(rule, {
          s: site.s,
          e: site.e,
          message: `This turns off the window's close button, and no script in the project handles \`NOTIFICATION_WM_CLOSE_REQUEST\`, so the player cannot quit by closing the window. Handle the notification where you save, or leave \`auto_accept_quit\` alone.`,
          fix: {
            tier: 'manual',
            note: `Add \`func _notification(what):\` with \`if what == NOTIFICATION_WM_CLOSE_REQUEST:\` to the script that owns quitting, save there, then call \`get_tree().quit()\`. If you do not need the confirmation, delete this line.`,
          },
          facts: { notification: 'NOTIFICATION_WM_CLOSE_REQUEST' },
          docs: [classDocsUrl(ctx.target, 'SceneTree', 'class-scenetree-property-auto-accept-quit'), classDocsUrl(ctx.target, 'Node', 'class-node-constant-notification-wm-close-request')],
        });
      }
    }
  },
});

/**
 * The calls that write something, and which argument is the path they write to. `mode` is the
 * argument that says how the file is opened, and a call in read mode is not a write.
 */
const WRITES = [
  { name: 'open', on: 'FileAccess', path: 0, mode: 1 },
  { name: 'save', on: 'ResourceSaver', path: 1 },
  { name: 'save', on: 'ConfigFile', path: 0 },
  { name: 'make_dir_absolute', on: 'DirAccess', path: 0 },
  { name: 'make_dir_recursive_absolute', on: 'DirAccess', path: 0 },
  { name: 'remove_absolute', on: 'DirAccess', path: 0 },
  { name: 'rename_absolute', on: 'DirAccess', path: 1 },
  { name: 'copy_absolute', on: 'DirAccess', path: 1 },
];

/**
 * The class a call is made on: the name itself for `ConfigFile.save(...)`, or the type of the
 * receiver for `var cfg := ConfigFile.new()` then `cfg.save(...)`, which is how most code writes it.
 */
function receiverClass(ctx, obj, accept) {
  if (obj?.type === 'Name' && accept(obj.name)) return obj.name;
  return receiverOf(ctx, obj, accept)?.type ?? null;
}

const WRITE_MODE = /\b(?:WRITE|WRITE_READ|READ_WRITE)\b/;

/** An absolute path literal: "/home/…", "C:/…", or a UNC "\\\\server\\…". */
const ABSOLUTE = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/;

/**
 * The `OS` call at the bottom of a chain: `OS.get_executable_path().get_base_dir() + "/x"` starts
 * from `get_executable_path`, however many methods are walked after it.
 */
function originCall(node, depth = 0) {
  if (!node || depth > 6 || node.type !== 'Call') return null;
  const callee = node.callee;
  if (callee?.type !== 'Attr') return null;
  if (callee.obj?.type === 'Name' && callee.obj.name === 'OS') return callee.name;
  return originCall(callee.obj, depth + 1);
}

/**
 * Where a path expression points when it leaves `user://`: the text to print and the node that
 * spells it, so a `const` is reported where it is written rather than where it is used.
 */
function outside(ctx, node, depth = 0) {
  if (!node || depth > 4) return null;
  if (node.type === 'Literal' && node.kind === 'string') {
    return ABSOLUTE.test(node.value) ? { where: node.value, node } : null;
  }
  if (node.type === 'Name') {
    // A `const` is reported where it is written; a local is followed to its initializer, which is
    // where the report should point, since that is the line that has to change.
    const decl = ctx.model?.consts?.get(node.name) ?? declarationFor(node, node.name)?.decl;
    return decl?.init ? outside(ctx, decl.init, depth + 1) : null;
  }
  // Only the left side: a literal joined onto something else ("/save.json") is a fragment of a
  // path, not an absolute one, so the base is what decides where the write lands.
  if (node.type === 'Binary') return outside(ctx, node.left, depth + 1);
  if (node.type === 'Call') {
    // `OS.get_executable_path()` and the path walks built on it end up beside the game.
    const asked = originCall(node);
    if (asked === 'get_executable_path') return { where: 'the folder the executable sits in', node };
    if (asked === 'get_environment') return { where: 'an environment variable', node };
  }
  return null;
}

defineRule({
  id: 'X013',
  family: 'X',
  title: 'Saves go somewhere an installed game cannot write',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  summary: 'A write uses an absolute path or builds one from the executable, which fails once the game is installed.',
  why: `Inside the editor a game can write almost anywhere. An exported game can count on \`user://\` only: on macOS the app sits in a read-only bundle, on Linux the install folder may be root-owned, and on Windows it lands under Program Files. A path built from \`OS.get_executable_path()\` writes beside the game, which breaks on all three and cannot be synced, because a store's cloud service uploads the \`user://\` folder you point it at.`,
  detail: `Use \`user://save.json\` for anything the player keeps, and \`res://\` only for reading data that shipped with the game. Do not build the path from \`OS.get_environment("APPDATA")\`: \`user://\` already resolves to the right folder on every platform.`,
  check(ctx, rule) {
    for (const call of ctx.nodes('Call')) {
      const callee = call.callee;
      if (callee?.type !== 'Attr') continue;
      const write = WRITES.find((w) => w.name === callee.name && receiverClass(ctx, callee.obj, (t) => t === w.on));
      if (!write) continue;
      if (write.mode !== undefined) {
        const mode = call.args[write.mode];
        if (!mode || !WRITE_MODE.test(ctx.text({ s: mode.s, e: mode.e }))) continue;
      }
      const path = call.args[write.path];
      const found = outside(ctx, path);
      if (!found) continue;
      ctx.report(rule, {
        s: found.node.s,
        e: found.node.e,
        message: `This writes to ${backtick(found.where)}, which an installed game cannot count on. Save under ${backtick('user://')} instead: that is the folder a store's cloud service can sync.`,
        fix: {
          tier: 'manual',
          note: `Replace the path with one under \`user://\`, for example \`user://save.json\`, or \`user://saves/\` plus the slot name. Keep the rest of the call as it is.`,
        },
        facts: { path: found.where, via: `${write.on}.${callee.name}` },
        docs: [docsUrl(ctx.target, 'tutorials/io/data_paths.html')],
      });
    }
  },
});

/** Hosts that sell something or take money. Opening a shop inside a build is what a review rejects. */
const SHOP_HOST = /(?:^|\.)(?:itch\.io|gumroad\.com|paypal\.com|stripe\.com|patreon\.com|ko-fi\.com|buymeacoffee\.com|xsolla\.com|fastspring\.com|humblebundle\.com|epicgames\.com|gog\.com|squareup\.com|lemonsqueezy\.com)$/;

/** The URL a string expression spells, following `+` of literals. */
function urlOf(node) {
  if (!node) return null;
  if (node.type === 'Literal' && node.kind === 'string') return node.value;
  if (node.type === 'Binary' && node.op === '+') {
    const left = urlOf(node.left);
    const right = urlOf(node.right);
    if (left === null && right === null) return null;
    return `${left ?? ''}${right ?? ''}`;
  }
  return null;
}

function hostOf(url) {
  const m = /^[a-z]+:\/\/([^/?#:]+)/i.exec(url);
  return m ? m[1].toLowerCase().replace(/^www\./, '') : null;
}

defineRule({
  id: 'X014',
  family: 'X',
  title: 'The game links to another store or payment page',
  severity: 'warning',
  confidence: 'medium',
  tier: 'manual',
  summary: 'Code opens a browser on a shop or payment host, which a storefront does not allow inside a build it sells.',
  why: `A build a store sells keeps its purchases inside that store. Steam's review guide says every purchase should go through Steam Wallet, with no links to other stores or payment methods, and a build that opens a checkout page is sent back. Opening your own site, the credits, or a wiki from a menu is normal; opening a page that sells the game, a DLC, or a donation is the part that fails review.`,
  detail: `If you sell outside the store, keep the link outside the build: on the store page, the press kit, or the manual. The same rule covers in-app purchases, which use the store's own API rather than \`OS.shell_open\` on a checkout URL.`,
  check(ctx, rule) {
    for (const call of ctx.nodes('Call')) {
      const callee = call.callee;
      if (callee?.type !== 'Attr' || callee.name !== 'shell_open') continue;
      if (callee.obj?.type !== 'Name' || callee.obj.name !== 'OS') continue;
      const url = urlOf(call.args[0]);
      const host = url && hostOf(url);
      if (!host || !SHOP_HOST.test(host)) continue;
      ctx.report(rule, {
        s: call.s,
        e: call.e,
        message: `This opens ${backtick(host)} from inside the game. A build a store sells keeps purchases in that store's wallet, and the review guide names links to other stores and payment methods as a reason to reject it.`,
        fix: {
          tier: 'manual',
          note: `Take the link out of the build and put it on the store page or the press kit. A donation page or a shop for something else counts too: the build must not send players to a payment page.`,
        },
        facts: { url, host },
        docs: [classDocsUrl(ctx.target, 'OS', 'class-os-method-shell-open')],
      });
    }
  },
});

/** Classes that live only in the editor binary, so a shipped script naming one fails to load. */
const EDITOR_NAME = /^Editor[A-Z]/;

/** Folders holding code that never ships. */
const TOOLING = /(?:^|\/)(?:tools?|tests?|build|ci)\//;

/** True when an `is_editor_hint()` guard wraps this node or sits in its function. */
function editorGuarded(node) {
  const fn = node._fn;
  if (fn && some(fn.body, (n) => n.type === 'Attr' && n.name === 'is_editor_hint')) return true;
  for (let p = node._p; p; p = p._p) {
    if (p.type === 'Branch' && some(p.cond, (n) => n.type === 'Attr' && n.name === 'is_editor_hint')) return true;
  }
  return false;
}

defineRule({
  id: 'W006',
  family: 'W',
  title: 'Editor-only API in a script that ships',
  severity: 'error',
  confidence: 'high',
  tier: 'manual',
  summary: 'A script that runs in the game names an Editor* class, which does not exist in an exported build.',
  why: `Editor classes such as \`EditorInterface\`, \`EditorPlugin\` and \`EditorSettings\` are part of the editor, not the game. A script that names one loads fine in the editor and fails in the export, where Godot cannot find the class and the scene that uses it does not start. That is a crash on launch, which Steam's review guide tests before it accepts a build.`,
  detail: `The editor-only path belongs in a \`@tool\` script or behind \`if Engine.is_editor_hint():\`, with the game code in plain nodes. A script under tools/, tests/, build/ or ci/ is tooling and is skipped.`,
  check(ctx, rule) {
    if (ctx.model?.flags?.tool) return;
    if (TOOLING.test(ctx.file.rel)) return;
    const seen = new Set();
    const sites = [...ctx.nodes('Name'), ...ctx.nodes('TypeRef')];
    for (const node of sites) {
      const name = node.name;
      if (!EDITOR_NAME.test(name) || seen.has(name)) continue;
      if (!ctx.facts.hasClass(name)) continue;
      if (editorGuarded(node)) continue;
      seen.add(name);
      ctx.report(rule, {
        s: node.s,
        e: node.e,
        message: `${backtick(name)} exists only in the editor. This is not a ${backtick('@tool')} script, so in an exported build it fails to load and the scene that uses it does not start.`,
        fix: {
          tier: 'manual',
          note: `Move the editor work into a \`@tool\` script, or wrap the calls in \`if Engine.is_editor_hint():\` so the shipped build never reaches them. What the game needs at runtime belongs in a normal script.`,
        },
        facts: { class: node.name },
        docs: [classDocsUrl(ctx.target, 'Engine', 'class-engine-method-is-editor-hint'), docsUrl(ctx.target, 'tutorials/plugins/running_code_in_the_editor.html')],
      });
    }
  },
});

/** `OS.is_debug_build()`, the debug branch of `has_feature`. */
function debugTest(node) {
  if (node?.type !== 'Call' || node.callee?.type !== 'Attr') return false;
  const { obj, name } = node.callee;
  if (obj?.type !== 'Name' || obj.name !== 'OS') return false;
  if (name === 'is_debug_build') return true;
  return name === 'has_feature' && node.args.some((a) => a.type === 'Literal' && a.value === 'debug');
}

/** Calls that only tell you something, so a debug-only branch around them costs the player nothing. */
const LOGGING = new Set(['print', 'prints', 'printt', 'printerr', 'print_rich', 'print_debug', 'printraw', 'print_verbose', 'push_error', 'push_warning', 'breakpoint']);

/** True when every statement under these nodes only reports: nothing changes, nothing returns early. */
function onlyLogs(nodes) {
  return nodes.every((node) => {
    let log = true;
    some(node, (n) => {
      if (n.type === 'Assign') { log = false; return true; }
      if (n.type === 'Return' || n.type === 'Break' || n.type === 'Continue') { log = false; return true; }
      if (n.type === 'Call') {
        const callee = n.callee;
        const name = callee?.type === 'Name' ? callee.name : callee?.type === 'Attr' ? callee.name : null;
        if (!name || !LOGGING.has(name)) { log = false; return true; }
      }
      return false;
    });
    return log;
  });
}

defineRule({
  id: 'X015',
  family: 'X',
  title: 'A debug-only branch the shipped build never takes',
  severity: 'advisory',
  confidence: 'context',
  tier: 'manual',
  summary: 'An if tests OS.is_debug_build() or has_feature("debug") around real work, so the release build quietly takes the other path.',
  why: `\`OS.is_debug_build()\` is true when Godot runs from the editor or a debug template, and false in the release build a store ships. A branch guarded by it is code the player never executes, so a feature that works while you test can be a stub in the build. Keep the check for logging and error text, where the other branch is harmless, and take it out of anything that decides how the game plays.`,
  detail: `\`OS.has_feature("debug")\` has the same meaning. \`OS.has_feature("editor")\` is the test for "inside the editor", and a \`@tool\` script never ships.`,
  check(ctx, rule) {
    for (const branch of ctx.nodes('Branch')) {
      if (!some(branch.cond, debugTest)) continue;
      if (onlyLogs(branch.body ?? [])) continue;
      ctx.report(rule, {
        node: branch.cond,
        message: `This branch runs only in a debug build. A release build takes the other path, so if this guards how the game plays, the player never gets it.`,
        fix: {
          tier: 'manual',
          note: `Keep the check for logging and messages. For behaviour, remove the guard or test what you mean, such as \`OS.has_feature("editor")\` for editor-only work.`,
        },
        docs: [classDocsUrl(ctx.target, 'OS', 'class-os-method-is-debug-build')],
      });
    }
  },
});
