// U001: a full-screen control that takes every click.
//
// A Control whose Mouse > Filter is Stop (the default for Control, Panel, ColorRect and the
// buttons) takes each click that lands on it, whatever it looks like: a fade rectangle at alpha 0
// still gets the click, nothing under it does, and `_unhandled_input` never hears of it. Pass
// (the default for TextureRect and the containers) hands the click to the parent instead of to
// the control below, so a button under it stays dead too. Only Ignore lets a click through.
// Measured with the engine on 4.2.2 and 4.7.2 (docs/phase0.md): which classes default to which,
// and that the control drawn last (in the highest canvas layer, then latest in tree order) is the
// one that gets the click. So the rule only speaks when something it would block is really
// there: a button below it in the scene tree, or a script that reads clicks `_unhandled_input`
// would never hear.

import { nodePathOf } from '../project/scene.mjs';
import { defineRule } from './registry.mjs';
import { backtick, classDocsUrl, eolOf, squash, targetsOf } from './util.mjs';

/** The Mouse > Filter each Control class starts with: 0 Stop, 1 Pass, 2 Ignore. A class not listed takes its parent's. */
const DEFAULT_FILTER = new Map([
  ['Control', 0],
  ...['BaseButton', 'Button', 'CheckBox', 'CheckButton', 'CodeEdit', 'ColorPickerButton', 'ColorRect', 'FoldableContainer', 'GraphEdit', 'GraphFrame', 'GraphNode',
    'HScrollBar', 'HSeparator', 'HSlider', 'ItemList', 'LineEdit', 'LinkButton', 'MenuBar', 'MenuButton', 'OptionButton', 'Panel', 'PanelContainer', 'ProgressBar',
    'Range', 'ReferenceRect', 'RichTextLabel', 'SpinBox', 'TabBar', 'TextEdit', 'TextureButton', 'Tree', 'VScrollBar', 'VSeparator', 'VSlider', 'VideoStreamPlayer',
    'VirtualJoystick'].map((c) => [c, 0]),
  ...['AspectRatioContainer', 'BoxContainer', 'CenterContainer', 'ColorPicker', 'Container', 'FlowContainer', 'GraphElement', 'GridContainer', 'HBoxContainer',
    'HFlowContainer', 'HSplitContainer', 'MarginContainer', 'ScrollContainer', 'SplitContainer', 'SubViewportContainer', 'TabContainer', 'TextureProgressBar',
    'TextureRect', 'VBoxContainer', 'VFlowContainer', 'VSplitContainer'].map((c) => [c, 1]),
  ['Label', 2],
  ['NinePatchRect', 2],
]);

const FILTER_NAMES = ['Stop', 'Pass', 'Ignore'];

/** Range controls that only show a value: a bar is drawn, not clicked or dragged. */
const DISPLAY_ONLY = new Set(['ProgressBar', 'TextureProgressBar']);

/** Controls a player can click, type into or drag. */
const INTERACTIVE = ['BaseButton', 'LineEdit', 'TextEdit', 'Range', 'Tree', 'ItemList', 'TabBar', 'TabContainer', 'ScrollContainer', 'GraphEdit', 'ColorPicker', 'MenuBar', 'SpinBox', 'VideoStreamPlayer'];

/** What a node named like this is for. */
const TRANSITION_NAME = /(fade|transition|curtain|wipe|blackout|flash|crossfade|vignette|dimmer|veil|screen_?shade)/i;
const HUD_NAME = /(?:^|[a-z0-9_ -])(?:HUD|Hud|hud|GUI|Gui|gui|UI|Ui|ui|Interface|interface)(?:$|[A-Z_ 0-9-])/;

/** Words in a script that say it handles the mouse or decides when the node shows. */
const SCRIPT_MANAGES = ['mouse_filter', 'set_mouse_filter', 'visible', 'hide', 'show', 'set_visible', '_gui_input', 'gui_input', '_input_event'];

/** The filter a class starts with. */
function defaultFilter(facts, type) {
  if (DEFAULT_FILTER.has(type)) return DEFAULT_FILTER.get(type);
  if (!facts.hasClass(type)) return null;
  for (const up of facts.ancestors(type)) if (DEFAULT_FILTER.has(up)) return DEFAULT_FILTER.get(up);
  return null;
}

const num = (decl, key) => {
  const p = decl.props.get(key);
  if (!p) return null;
  const n = Number(p.raw);
  return Number.isFinite(n) ? n : NaN;
};

/** The alpha of `Color(r, g, b, a)`; null when the node does not set it, NaN when it is written some other way. */
function alphaOf(decl, key) {
  const p = decl.props.get(key);
  if (!p) return null;
  const m = /^Color\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*([^,)]+)\)$/.exec(p.raw.trim());
  return m ? Number(m[1]) : Number.NaN;
}

/** Anchored over the whole parent: the "Full Rect" preset, or all four anchors written out. */
function fullRect(decl) {
  if (num(decl, 'layout_mode') === 2) return false; // inside a container, which decides the size
  if (num(decl, 'anchors_preset') === 15) return true;
  return num(decl, 'anchor_right') === 1 && num(decl, 'anchor_bottom') === 1 && (num(decl, 'anchor_left') ?? 0) === 0 && (num(decl, 'anchor_top') ?? 0) === 0;
}

defineRule({
  id: 'U001',
  family: 'U',
  title: 'Full-screen control that takes every click',
  severity: 'warning',
  confidence: 'medium',
  tier: 'auto',
  languages: ['scene'],
  summary: 'A full-screen ColorRect, Panel or Control that is see-through, or named like a fade or a HUD, with Mouse > Filter left on Stop (or Pass), drawn over a button or a script that reads clicks: it takes every click, so the button does nothing and `_unhandled_input` never hears the click.',
  why: 'A Control whose Mouse > Filter is Stop (the default for Control, Panel, ColorRect, PanelContainer and every button) takes each click that lands on it, even when it is fully transparent, and nothing under it gets that click: buttons below do nothing, and `_unhandled_input` never sees it (checked in 4.2 and 4.7). Pass, the default for TextureRect and the containers, hands the click to the parent instead of the control underneath, so a button below stays dead.\n\nOnly Ignore lets a click through. A fade or flash rectangle that stays in the scene at alpha 0 is the usual culprit. Which control wins is the one drawn last: the higher CanvasLayer `layer`, then the one later in the scene tree.',
  checkScene(ctx, rule) {
    const { file, project } = ctx;
    const { parsed } = file;
    if (parsed.kind !== 'scene' || file.thirdParty || project.config.isGodot3) return;
    const byPath = new Map(parsed.nodes.map((n) => [nodePathOf(n), n]));
    const overridden = hostOverrides(ctx.scan).has(file.res);
    const filterSet = targetsOf(ctx.scan, { assigns: ['mouse_filter'], calls: ['set_mouse_filter'] });
    const visibilitySet = targetsOf(ctx.scan, { assigns: ['visible'], calls: ['hide', 'show', 'set_visible'] });

    for (const decl of parsed.nodes) {
      if (!decl.type || decl.instance) continue;
      const base = defaultFilter(ctx.facts, decl.type);
      if (base === null) continue; // not a Control
      const given = num(decl, 'mouse_filter');
      if (Number.isNaN(given)) continue;
      const filter = given ?? base;
      if (filter === 2 || !fullRect(decl) || hidden(decl, byPath)) continue;
      if (decl.parent === null && overridden) continue; // a scene that holds this one sets its own Mouse > Filter or visibility
      const name = decl.name;
      const key = squash(name);
      if (filterSet.has(key) || visibilitySet.has(key)) continue; // some script decides
      const script = scriptOf(project, parsed, decl);
      if (script && script.ast.tokens.some((t) => SCRIPT_MANAGES.includes(t.v))) continue;
      const path = nodePathOf(decl);
      if (parsed.connections.some((c) => c.from === path && /gui_input|mouse_(entered|exited)/.test(c.signal))) continue;

      const alpha = [alphaOf(decl, 'color'), alphaOf(decl, 'modulate'), alphaOf(decl, 'self_modulate')];
      if (alpha.some((a) => a !== null && Number.isNaN(a))) continue;
      const inside = below(parsed, decl);
      if (inside.some((d) => interactive(ctx, d))) continue; // a menu: what is inside takes clicks, and the backdrop is meant to
      const invisible = decl.type === 'ColorRect' ? alpha[0] === 0 || alpha[1] === 0 || alpha[2] === 0 : alpha[1] === 0 || alpha[2] === 0;
      const named = TRANSITION_NAME.test(name);
      const hud = filter === 0 && decl.type === 'Control' && HUD_NAME.test(name) && inside.length > 0; // a script that never touches the filter (checked above) does not change what the node does to a click
      if (!invisible && !named && !hud) continue;

      const under = controlsUnder(ctx, decl);
      const reader = under.length || filter !== 0 ? null : clickReader(ctx.scan);
      if (!under.length && !reader) continue; // nothing the overlay would block

      const kind = invisible ? 'transparent' : named ? 'named' : 'hud';
      const how = filter === 0
        ? 'its Mouse > Filter is Stop, the default'
        : 'its Mouse > Filter is Pass, which hands a click to its parent and not to the controls under it';
      const a = /^[AEIOU]/.test(decl.type) ? 'an' : 'a';
      const effect = under.length
        ? `It is drawn over ${describe(under)}, so ${under.length === 1 ? 'that control gets' : 'those controls get'} no clicks.`
        : `So \`_unhandled_input\` in ${backtick(reader)} never hears a click.`;
      let message;
      if (kind === 'transparent') {
        message = `${backtick(name)} (${a} ${decl.type}) covers the whole screen and is see-through, but ${how}. ${effect}`;
      } else if (kind === 'named') {
        message = `${backtick(name)} (${a} ${decl.type}) covers the whole screen and is named like a screen effect, and ${how}. While it sits there, even when nothing shows, it takes every click first. ${effect}`;
      } else {
        message = `${backtick(name)} is a full-screen Control with nothing inside that takes clicks, but ${how}. ${effect}`;
      }
      ctx.report(rule, {
        s: decl.s, e: decl.e,
        severity: kind === 'hud' ? 'advisory' : 'warning',
        message,
        fix: {
          tier: kind === 'transparent' ? 'auto' : 'review',
          note: `Set Mouse > Filter to Ignore (\`mouse_filter = 2\`) on ${backtick(name)}. ${kind === 'hud' ? 'Its children keep their own setting, so a button inside still works.' : 'Clicks then reach what is under it.'}${kind === 'transparent' ? '' : ' If the node is meant to block clicks while it shows (a menu behind a dim), leave it as it is.'}`,
          edits: [setFilter(file, decl)],
        },
        docs: [classDocsUrl(project.target, 'Control', 'class-control-property-mouse-filter')],
        facts: { node: name, type: decl.type, kind, filter: FILTER_NAMES[filter], under: under.map((n) => n.path), reader },
      });
    }
  },
});

/** `visible = false` on the node or any node above it in the scene. */
function hidden(decl, byPath) {
  for (let d = decl; d; d = d.parent === null ? null : byPath.get(d.parent)) {
    if (d.props.get('visible')?.raw === 'false') return true;
    if (d.parent === null) break;
  }
  return false;
}

/** The nodes inside `decl`, by path. */
function below(parsed, decl) {
  const path = nodePathOf(decl);
  if (path === '.') return parsed.nodes.filter((n) => n !== decl);
  return parsed.nodes.filter((n) => n.parent === path || (n.parent !== null && n.parent.startsWith(`${path}/`)));
}

/** Whether a player may click, type into or drag the node, or whether that cannot be told. */
function interactive(ctx, decl) {
  if (decl.instance || decl.instancePlaceholder) return true;
  if (!decl.type || !ctx.facts.hasClass(decl.type)) return true;
  if (DISPLAY_ONLY.has(decl.type)) return false;
  return INTERACTIVE.some((c) => decl.type === c || ctx.facts.isSubclassOf(decl.type, c));
}

/** A control a player can click: by its class, or because its script reads clicks on it. */
function clickable(ctx, node) {
  if (!node.type || node.unknown || !ctx.facts.hasClass(node.type) || DISPLAY_ONLY.has(node.type)) return false;
  if (INTERACTIVE.some((c) => node.type === c || ctx.facts.isSubclassOf(node.type, c))) return true;
  if (!node.scriptRes) return false;
  return !!ctx.project.scripts.get(node.scriptRes)?.ast.tokens.some((t) => t.t === 'ident' && t.v === '_gui_input');
}

/**
 * The clickable controls an overlay is drawn over, wherever the scene it is in ends up: in its own
 * scene and in every scene that instances it. A control counts when it is on a lower canvas layer,
 * or on the same one and earlier in tree order, and in the same viewport.
 */
function controlsUnder(ctx, decl) {
  const trees = ctx.project.trees;
  const out = [];
  for (const { res, node } of trees.placesOf(decl)) {
    const order = trees.stacking(res);
    const mine = order.get(node);
    if (!mine || mine.layer === null) continue;
    const inside = new Set([node, ...node.descendants()]);
    for (const [other, at] of order) {
      if (inside.has(other) || at.layer === null || at.view !== mine.view || !clickable(ctx, other)) continue;
      if (at.layer < mine.layer || (at.layer === mine.layer && at.rank < mine.rank)) out.push(other);
    }
    if (out.length) break;
  }
  return out;
}

/** "`Play` (a Button)", "`Play` (a Button) and `Quit` (a Button)", "`Play` (a Button) and 3 more controls" */
function describe(nodes) {
  const one = (n) => `${backtick(n.name)} (${/^[AEIOU]/.test(n.type) ? 'an' : 'a'} ${n.type})`;
  if (nodes.length <= 2) return nodes.map(one).join(' and ');
  return `${one(nodes[0])} and ${nodes.length - 1} more controls`;
}

const MOUSE_WORDS = ['InputEventMouseButton', 'InputEventMouse', 'get_global_mouse_position', 'get_local_mouse_position', 'MOUSE_BUTTON_LEFT', 'MOUSE_BUTTON_RIGHT', 'BUTTON_LEFT', 'BUTTON_RIGHT'];

/**
 * The first script that waits for a click in `_unhandled_input` or `_input_event`, the two places a
 * Stop control keeps a click from: its project-relative path, or null.
 */
function clickReader(scan) {
  return scan.memo('u001-click-reader', () => {
    const mouseActions = new Set();
    for (const [name, action] of scan.project.config.inputActions) if (action.raw?.includes('InputEventMouseButton')) mouseActions.add(name);
    for (const file of scan.project.ownScripts()) {
      const words = new Set();
      const strings = new Set();
      for (const t of file.ast.tokens) {
        if (t.t === 'ident') words.add(t.v);
        else if (t.t === 'str') strings.add(t.content);
      }
      if (words.has('_input_event')) return file.rel;
      if (!words.has('_unhandled_input')) continue;
      if (MOUSE_WORDS.some((w) => words.has(w)) || [...mouseActions].some((a) => strings.has(a))) return file.rel;
    }
    return null;
  });
}

/** The script file a node block attaches, or null. */
function scriptOf(project, parsed, decl) {
  const ref = decl.scriptRef;
  if (!ref || ref.ref !== 'ExtResource') return null;
  const path = parsed.extResources.get(ref.id)?.path;
  return path ? project.scripts.get(path) ?? null : null;
}

/** The scenes some other scene puts in with a Mouse > Filter or visibility of its own on the instance. */
function hostOverrides(scan) {
  return scan.memo('u001-host-overrides', () => {
    const out = new Set();
    for (const scene of scan.project.scenes.values()) {
      if (!scene.isScene) continue;
      const { parsed } = scene;
      for (const decl of parsed.nodes) {
        if (!decl.instance || decl.instance.ref !== 'ExtResource' || (!decl.props.has('mouse_filter') && !decl.props.has('visible'))) continue;
        const path = parsed.extResources.get(decl.instance.id)?.path;
        if (path) out.add(path);
      }
    }
    return out;
  });
}

/** The edit that makes the node ignore the mouse: a new line at the end of its block, or the value of the line it has. */
function setFilter(file, decl) {
  const have = decl.props.get('mouse_filter');
  if (have) return { s: have.s, e: have.e, text: '2' };
  const eol = eolOf(file);
  const next = file.lineStarts[decl.block.lastLine];
  if (next === undefined) return { s: file.src.length, e: file.src.length, text: `${file.src.endsWith('\n') ? '' : eol}mouse_filter = 2${eol}` };
  return { s: next, e: next, text: `mouse_filter = 2${eol}` };
}
