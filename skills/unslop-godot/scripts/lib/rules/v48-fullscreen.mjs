// Godot 4.8 scene/main/window.cpp checks ui_toggle_fullscreen BEFORE push_input().
// tools/probes/fullscreen-shortcut.gd: absent on 4.7.2. On 4.8 for macOS the
// default matches Alt+Enter and Ctrl+Cmd+F, even if the base action is rebound.
// Rebinding ui_toggle_fullscreen.macos instead changed the match to F11.
import { walk } from '../gdscript/parser.mjs';
import { defineRule } from './registry.mjs';
import { backtick, calleeOf, docsUrl, some } from './util.mjs';

const ACTION = 'ui_toggle_fullscreen';
const ENABLED = 'window/size/enable_toggle_fullscreen_shortcut';
const MODIFIERS = ['ctrl', 'meta', 'alt', 'shift'];
const EVENTS = new Set(['_input', '_unhandled_input', '_unhandled_key_input', '_shortcut_input', '_gui_input']);

// Compare complete chords, never combine a key in one event with modifiers in another.
function bindings(entry) {
  const keys = [];
  for (const [, fields] of entry.raw.matchAll(/Object\(\s*InputEventKey\s*,([^)]*)\)/g)) {
    const props = new Map([...fields.matchAll(/"(\w+)"\s*:\s*(true|false|\d+)/g)].map(([, k, v]) => [k, v]));
    const code = [props.get('keycode'), props.get('physical_keycode')].find((s) => s && s !== '0');
    if (!code || props.get('command_or_control_autoremap') === 'true') continue;
    keys.push(chord(code, (m) => props.get(m + '_pressed') === 'true'));
  }
  return keys;
}

function chord(code, has) {
  return [...MODIFIERS.filter(has), code].join('+');
}

function shortcut(ctx, mac) {
  const config = ctx.project.config;
  const suffix = mac ? '.macos' : '';
  const enabled = config.setting('display', ENABLED + suffix) ?? config.setting('display', ENABLED);
  if (enabled !== undefined && !/^true\b/.test(enabled)) return null;
  const entry = config.inputActions.get(ACTION + suffix);
  if (entry) return entry.events.length ? { keys: bindings(entry), line: entry.line } : null;
  const keys = ['alt+' + ctx.facts.resolve('@GlobalScope', 'KEY_ENTER').value];
  if (mac) keys.push('ctrl+meta+' + ctx.facts.resolve('@GlobalScope', 'KEY_F').value);
  return { keys };
}

// A positive press in the same branch as the mode change. Leave negated guards,
// user objects with lookalike methods, and expressions built at runtime alone.
function* terms(expr) {
  if (expr.type === 'Binary' && ['and', '&&'].includes(expr.op)) {
    yield* terms(expr.left);
    yield* terms(expr.right);
  } else yield expr;
}

function trigger(ctx, branch) {
  const fn = branch._fn;
  const event = EVENTS.has(fn?.name) ? fn.params[0]?.name : null;
  const onEvent = (obj) => obj?.type === 'Name' && obj.name === event;
  const modifiers = new Set();
  let action, key;
  for (const t of terms(branch.cond)) {
    if (t.type === 'Unary' && t.op === 'not' && t.arg.callee?.name === 'is_action_pressed' && t.arg.args[0]?.value === ACTION) return null;
    if (t.type === 'Call') {
      const { name, recv } = calleeOf(t);
      const input = recv?._ref?.cls === 'Input' && (name === 'is_action_just_pressed' || name === 'is_action_pressed');
      if (!input && !(onEvent(recv) && name === 'is_action_pressed')) continue;
      const arg = t.args[0];
      const decl = arg?._ref?.decl ?? arg?._ref?.hit?.node;
      const literal = decl?.isConst ? decl.init : arg;
      if (literal?.type === 'Literal' && ['string', 'stringname'].includes(literal.kind)) action = literal.value;
    }
    if (t.type === 'Attr' && onEvent(t.obj)) modifiers.add(t.name);
    if (t.type === 'Binary' && t.op === '==') {
      const [attr, value] = t.left.type === 'Attr' ? [t.left, t.right] : [t.right, t.left];
      if (!onEvent(attr.obj) || !['keycode', 'physical_keycode'].includes(attr.name)) continue;
      if (value.type === 'Name' && value.name.startsWith('KEY_')) key = ctx.facts.resolve('@GlobalScope', value.name)?.value;
    }
  }
  if (action) return { action };
  return key ? { key: chord(key, (m) => modifiers.has(m + '_pressed')) } : null;
}

function windowObject(obj) {
  const local = obj?._ref?.decl;
  if (local?.init && !some(obj._fn, (n) => n.type === 'Assign' && n.target._ref?.decl === local)) obj = local.init;
  const call = obj?.type === 'Attr' && obj.name === 'root' ? obj.obj : obj;
  if (call?.type !== 'Call') return false;
  const { name, recv } = calleeOf(call);
  return (!recv || recv.type === 'Self') && name === (call === obj ? 'get_window' : 'get_tree');
}

function writesMode(node, follow = true) {
  if (node._lambda) return false;
  if (node.type === 'Assign' && node.target.type === 'Attr' && node.target.name === 'mode') return windowObject(node.target.obj);
  if (node.type !== 'Call') return false;
  const { name, recv } = calleeOf(node);
  if (name === 'window_set_mode' && recv?._ref?.cls === 'DisplayServer') {
    const id = node.args[1];
    return node.args.length === 1 || (id?.obj?._ref?.cls === 'DisplayServer' && id.name === 'MAIN_WINDOW_ID');
  }
  if (name === 'set_mode') return windowObject(recv);
  if (follow && (!recv || recv.type === 'Self')) {
    const helper = node._cls.funcs.get(name);
    return helper?.body.some((stmt) => some(stmt, (n) => writesMode(n, false)));
  }
  return false;
}

// Runtime rebinding invalidates the static link between the two actions.
function erasedActions(project) {
  const erased = new Set();
  for (const file of project.scripts.values()) {
    if (!file.src.includes('InputMap')) continue;
    walk(file.ast, (n) => {
      if (n.type !== 'Call' || n.callee.obj?.name !== 'InputMap') return;
      if (['action_erase_events', 'action_erase_event', 'erase_action'].includes(n.callee.name) && n.args[0]?.value) {
        erased.add(n.args[0].value);
      }
    });
  }
  return erased;
}

function match(ctx, hit, mac) {
  const shortcutMap = ctx.scan.memo('fullscreen:' + mac, () => shortcut(ctx, mac));
  if (!shortcutMap) return null;
  if (hit.action === ACTION) return { label: backtick(ACTION), line: shortcutMap.line };
  const map = ctx.project.config.inputActions;
  const entry = mac && map.has(hit.action + '.macos') ? map.get(hit.action + '.macos') : map.get(hit.action);
  const keys = hit.key ? [hit.key] : entry ? bindings(entry) : [];
  const key = keys.find((k) => shortcutMap.keys.includes(k));
  if (!key) return null;
  const names = ctx.scan.memo('fullscreen:key-names', () => {
    const keys = [...ctx.facts.memberNames('@GlobalScope')].filter((n) => n.startsWith('KEY_'));
    return new Map(keys.map((n) => [ctx.facts.resolve('@GlobalScope', n).value, n.slice(4)]));
  });
  const describe = (chord) => {
    const parts = chord.split('+');
    const code = parts.pop();
    return [...parts.map((p) => ({ ctrl: 'Ctrl', meta: 'Cmd', alt: 'Alt', shift: 'Shift' })[p]), names.get(code) ?? code].join('+').replace(/ENTER$/, 'Enter');
  };
  const label = describe(key);
  // Removing the branch would also remove non-overlapping shortcuts on this action.
  const otherKeys = [...new Set(keys.filter((k) => !shortcutMap.keys.includes(k)).map(describe))];
  return { label: entry ? `${backtick(hit.action)} (${label})` : label, line: entry?.line ?? shortcutMap.line, otherKeys };
}

defineRule({
  id: 'V015',
  family: 'V',
  title: 'The game and Godot both handle the fullscreen shortcut',
  severity: 'warning',
  confidence: 'medium',
  tier: 'manual',
  needsProject: true,
  needsConfig: true,
  summary: 'A script changes window mode on the same shortcut Godot 4.8 uses for fullscreen.',
  why: 'From Godot 4.8 the main window handles ui_toggle_fullscreen before sending the event to nodes. A second toggle can put the player straight back in the previous mode. Test outside the embedded game window, where the built-in shortcut is inactive.\n\nThe check compares keyboard bindings in project.godot, including the separate macOS binding. It follows one local helper call. Runtime changes to the Input Map and platform overrides can change which key reaches a handler.',
  check(ctx, rule) {
    if (ctx.model.flags.tool || ctx.project.config.isGodot3 || !ctx.file.src.includes('mode')) return;
    if (!ctx.facts.resolve('ProjectSettings', 'input/' + ACTION)) return;
    for (const branch of ctx.nodes('Branch')) {
      if (!branch.cond || branch._lambda) continue;
      const hit = trigger(ctx, branch);
      if (!hit) continue;
      const base = match(ctx, hit, false);
      const mac = match(ctx, hit, true);
      const overlap = base ?? mac;
      if (!overlap || !branch.body.some((stmt) => some(stmt, (n) => writesMode(n)))) continue;
      const erased = ctx.scan.memo('fullscreen:remapped', () => erasedActions(ctx.project));
      if (erased.has(ACTION)) return;
      if (erased.has(hit.action)) continue;
      const platform = !base ? ' on macOS' : !mac ? ' with the base Input Map' : '';
      const source = overlap.line ? ` (project.godot:${overlap.line})` : '';
      const keep = overlap.otherKeys?.length ? ` Preserve the other bindings on this action (${overlap.otherKeys.join(', ')}) if removing the script handler.` : '';
      ctx.report(rule, {
        node: branch.cond,
        message: `${overlap.label} already toggles fullscreen${platform}${source}. This branch also changes window mode.`,
        fix: { note: 'Keep one toggle. Bind the desired keys to `ui_toggle_fullscreen` in Input Map (Show Built-in Actions), or keep the script and disable `display/window/size/enable_toggle_fullscreen_shortcut`.' + keep },
        facts: { changedIn: '4.8', action: hit.action, bindingLine: overlap.line, builtIn: ACTION, macOnly: !base, otherKeys: overlap.otherKeys ?? [] },
        docs: [docsUrl('4.8', 'tutorials/migrating/upgrading_to_godot_4.8.html#input')],
      });
    }
  },
});
