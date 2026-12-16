import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, scanFiles } from './harness.mjs';

const key = (code, alt = false) => `Object(InputEventKey,
"alt_pressed": ${alt},
"physical_keycode": ${code}
)`;
const action = (name, ...keys) => `${name}={
"deadzone": 0.5,
"events": [${keys.join(',\n')}]
}
`;
const altEnter = key(4194309, true);
const f11 = key(4194342);
const builtIn = 'ui_toggle_fullscreen';
const custom = 'change_display';
const handler = (name = custom) => `extends Node

func _unhandled_input(ev: InputEvent) -> void:
	if ev.is_action_pressed(&"${name}"):
		get_tree().root.mode = Window.MODE_FULLSCREEN if get_tree().root.mode == Window.MODE_WINDOWED else Window.MODE_WINDOWED
`;

function findings(settings, src = handler(), version = '4.8') {
  const result = scanFiles({ 'project.godot': projectGodot(version) + settings, 'input.gd': src }, { only: ['V015', 'R002'] });
  assert.deepEqual(result.internalErrors, []);
  return result.findings;
}

test('V015 matches the key and modifiers of a multiline Input Map event, even after another key', () => {
  const settings = action(custom, f11, altEnter);
  const hits = findings(settings);
  assert.deepEqual(hits.map((f) => [f.id, f.line, f.fix.tier]), [['V015', 4, 'manual']]);
  assert.match(hits[0].message, /change_display/);
  assert.match(hits[0].message, /Alt\+Enter/);
  assert.match(hits[0].fix.note, /F11/);
  assert.deepEqual(findings(action(custom, f11)), []);
  assert.deepEqual(findings(action(custom, key(4194309))), []);
  assert.deepEqual(findings(settings, handler(), '4.7.2'), []);
  assert.deepEqual(findings(settings + '\n[display]\nwindow/size/enable_toggle_fullscreen_shortcut=false\n'), []);
});

test('V015 honors remapped and empty actions, including the separate macOS binding', () => {
  const remapped = action(builtIn, f11);
  const both = remapped + action(builtIn + '.macos', f11);
  assert.deepEqual(findings(both + action(custom, altEnter)), []);
  assert.deepEqual(findings(both + action(custom, f11)).map((f) => f.id), ['V015']);
  assert.deepEqual(findings(action(builtIn) + action(builtIn + '.macos'), handler(builtIn)), []);
  const mac = findings(remapped + action(custom, altEnter));
  assert.equal(mac.length, 1);
  assert.match(mac[0].message, /macOS/);
  assert.deepEqual(findings(remapped + action(custom, altEnter) + '\n[display]\nwindow/size/enable_toggle_fullscreen_shortcut.macos=false\n'), []);
});

test('V015 stays out of separate windows, deferred callbacks and action remapping', () => {
  const settings = action(custom, altEnter);
  const code = handler();
  assert.deepEqual(findings(settings, code.replaceAll('get_tree().root', '$Subwindow')), []);
  assert.deepEqual(findings(settings, code.replace('get_tree().root.mode =', 'var later = func(): get_tree().root.mode =')), []);
  assert.deepEqual(findings(settings, code + '\nfunc _ready():\n\tInputMap.action_erase_events(&"ui_toggle_fullscreen")\n'), []);
  assert.deepEqual(findings(settings, code + '\nfunc _ready():\n\tInputMap.action_erase_events(&"change_display")\n'), []);
  assert.deepEqual(findings(settings, code.replace('if ev.', 'if not ev.is_action_pressed("ui_toggle_fullscreen") and ev.')), []);
});

test('V015 follows a local window, an explicit main window ID and constant action names', () => {
  const code = handler(builtIn).replace('if ev.', 'var window := get_window()\n\tif ev.').replaceAll('get_tree().root', 'window');
  assert.deepEqual(findings('', code).map((f) => f.id), ['V015']);
  const display = code.replace(/window\.mode = .*/, 'DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN, DisplayServer.MAIN_WINDOW_ID)');
  assert.deepEqual(findings('', display).map((f) => f.id), ['V015']);
  assert.deepEqual(findings('', display.replace('DisplayServer.MAIN_WINDOW_ID', '2')), []);
  const constant = handler(builtIn).replace('&"ui_toggle_fullscreen"', 'SWITCH').replace('extends Node', 'extends Node\nconst SWITCH := &"ui_toggle_fullscreen"');
  assert.deepEqual(findings('', constant).map((f) => f.id), ['V015']);
});

test('V015 recognizes Ctrl+Cmd+F on macOS and separates two events with different modifiers', () => {
  const checked = handler().replace('ev.is_action_pressed(&"change_display")', 'ev is InputEventKey and ev.pressed and ev.ctrl_pressed and ev.meta_pressed and ev.keycode == KEY_F');
  const [mac] = findings('', checked);
  assert.equal(mac.id, 'V015');
  assert.match(mac.message, /Ctrl\+Cmd\+F.*macOS/);
  assert.deepEqual(findings(action(custom, key(4194309), key(4194342, true))), []);
});

test('R002 understands a user-defined ui_toggle_fullscreen before 4.8 and the built-in from 4.8', () => {
  assert.deepEqual(findings(action(builtIn, f11), handler(builtIn), '4.7'), []);
  assert.deepEqual(findings('', handler(builtIn), '4.7').map((f) => f.id), ['R002']);
  assert.deepEqual(findings('', handler(builtIn), '4.8').map((f) => f.id), ['V015']);
  assert.deepEqual(findings('', handler(builtIn).replace('if ev.', 'if InputMap.has_action("ui_toggle_fullscreen") and ev.'), '4.7'), []);
  assert.deepEqual(findings('', handler(builtIn) + '\nfunc _ready():\n\tInputMap.add_action(&"ui_toggle_fullscreen")\n', '4.7'), []);
});
