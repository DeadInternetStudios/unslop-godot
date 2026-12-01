// I001: gameplay input read in `_input()`. A node's `_input()` sees an event before the
// interface does, and every click or key goes through it even when a button has just used it.
// `_unhandled_input()` only gets what the interface left over, so a click on a menu button
// does not also fire the weapon behind it.

import { walk } from '../gdscript/parser.mjs';
import { defineRule } from './registry.mjs';
import { backtick } from './util.mjs';

/** Actions a script may read in `_input()` without any harm: menus, pause and debugging. */
const INTERFACE_ACTION = /^(ui_|pause|menu|escape|cancel|quit|exit|back|fullscreen|toggle_fullscreen|screenshot|debug|console|settings|options|inventory|map|restart|reset)/i;
const ACTION_CALLS = new Set(['is_action_pressed', 'is_action_released', 'is_action']);
const CONTROLS = ['BaseButton', 'LineEdit', 'TextEdit', 'Range', 'ItemList', 'Tree', 'TabBar'];

/** True when some scene of the project has a node a click can land on: a button, a field, a slider, a list. */
function hasInteractiveUi(scan) {
  return scan.memo('interactive-ui', () => {
    const { facts } = scan.project;
    for (const scene of scan.project.ownScenes()) {
      if (!scene.isScene) continue;
      for (const node of scene.parsed.nodes) {
        if (node.type && CONTROLS.some((c) => node.type === c || facts.isSubclassOf(node.type, c))) return true;
      }
    }
    for (const file of scan.project.ownScripts()) {
      if (/\b(?:Button|CheckBox|CheckButton|LineEdit|OptionButton|TextureButton)\.new\(/.test(file.src)) return true;
    }
    return false;
  });
}

/** Keys the interface uses itself: accept, focus and navigation. A key bound to one of them reaches a focused button too. */
const INTERFACE_KEYS = ['KEY_SPACE', 'KEY_ENTER', 'KEY_KP_ENTER', 'KEY_TAB', 'KEY_LEFT', 'KEY_UP', 'KEY_RIGHT', 'KEY_DOWN'];

/**
 * How pressing what an action is bound to can also reach the interface: 'mouse' for a mouse
 * button (which a button under the cursor takes), 'key' for a key the interface itself uses,
 * or null. An action with no recorded binding counts as 'mouse', since nothing says otherwise.
 */
function reachesInterface(project, name) {
  const action = project.config.inputActions.get(name);
  if (!action?.raw || !action.events.length) return 'mouse';
  const codes = new Set(INTERFACE_KEYS.map((k) => project.facts.resolve('@GlobalScope', k)?.value).filter(Boolean));
  let how = null;
  for (const part of action.raw.split('Object(').slice(1)) {
    if (part.startsWith('InputEventMouseButton')) return 'mouse';
    if (!part.startsWith('InputEventKey')) continue;
    for (const m of part.matchAll(/"(?:physical_keycode|keycode)":\s*(\d+)/g)) if (codes.has(m[1])) how = 'key';
  }
  return how;
}

/** What the `_input` body does with the event: the gameplay actions it reads, and anything that says it knows what it is doing. */
function inspect(ctx, fn) {
  const found = { actions: [], isMouse: false, pressed: false, consumes: false };
  for (const stmt of fn.body) {
    walk(stmt, (node, parent) => {
      if (node.type === 'Call' && node.callee.type === 'Attr') {
        const name = node.callee.name;
        if (ACTION_CALLS.has(name) && node.args[0]?.type === 'Literal' && node.args[0].kind !== 'int') {
          found.actions.push({ name: node.args[0].value, node });
        } else if (name === 'set_input_as_handled' || name === 'accept_event') {
          found.consumes = true;
        }
      } else if (node.type === 'Is' && /InputEventMouseButton/.test(ctx.text(node.typeRef ?? node))) {
        found.isMouse = true;
      } else if (node.type === 'Attr' && node.name === 'pressed' && parent?.type !== 'Unary') {
        found.pressed = true; // reading `pressed` is a click; `not event.pressed` is a release, which an interface does not take
      } else if (node.type === 'Call' && node.callee.type === 'Attr' && node.callee.name === 'is_pressed' && parent?.type !== 'Unary') {
        found.pressed = true;
      }
      return undefined;
    });
  }
  found.mouse = found.isMouse && found.pressed;
  return found;
}

defineRule({
  id: 'I001',
  family: 'I',
  title: 'Gameplay input read in _input()',
  severity: 'warning',
  confidence: 'context',
  tier: 'review',
  summary: 'An `_input(event)` function that reads gameplay actions or mouse clicks (shoot, jump, click to move) in a game that has buttons, fields or sliders.',
  why: '`_input()` receives every event before the interface does, so a click on a menu button also fires the weapon, moves the character or places the building behind it. `_unhandled_input()` receives only the events the interface did not use. The game works until a menu is on screen, then plays itself behind it.',
  check(ctx, rule) {
    const fn = ctx.model.funcs.get('_input');
    if (!fn || fn.bodiless) return;
    if (ctx.model.flags.tool) return;
    const { native } = ctx.resolver.chain(ctx.model);
    if (native && (ctx.facts.isSubclassOf(native, 'Control') || ctx.facts.isSubclassOf(native, 'Window') || ctx.facts.isSubclassOf(native, 'Popup'))) return;
    const seen = inspect(ctx, fn);
    if (seen.consumes || ctx.file.src.includes('MOUSE_MODE_CAPTURED')) return; // a captured mouse has no interface under it
    const how = new Map(seen.actions.filter((a) => !INTERFACE_ACTION.test(a.name)).map((a) => [a.name, reachesInterface(ctx.project, a.name)]));
    const gameplay = seen.actions.filter((a) => how.get(a.name));
    if (!gameplay.length && !seen.mouse) return;
    if (!hasInteractiveUi(ctx.scan)) return;
    const what = gameplay.length ? `the action${gameplay.length > 1 ? 's' : ''} ${[...new Set(gameplay.map((a) => backtick(a.name)))].slice(0, 3).join(', ')}` : 'mouse clicks';
    const clash = ctx.model.funcs.has('_unhandled_input');
    const byMouse = seen.mouse || gameplay.some((a) => how.get(a.name) === 'mouse');
    ctx.report(rule, {
      s: fn.nameTok.s, e: fn.nameTok.e,
      severity: byMouse ? 'warning' : 'advisory',
      message: `\`_input\` reads ${what}. It sees every ${byMouse ? 'click' : 'event'} before the buttons do, so ${byMouse ? 'a click on a menu' : 'a key a focused button also uses'} also does what the game does for it.`,
      fix: clash
        ? { tier: 'manual', note: 'Move this code into the _unhandled_input function this script already has.' }
        : { tier: 'review', note: 'Rename _input to _unhandled_input, so only events the interface did not use reach this code.', edits: [{ s: fn.nameTok.s, e: fn.nameTok.e, text: '_unhandled_input' }] },
      facts: { actions: gameplay.map((a) => a.name), mouse: seen.mouse },
    });
  },
});
