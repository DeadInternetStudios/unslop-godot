extends SceneTree

# The main window asks is_action_pressed("ui_toggle_fullscreen") before delivering
# the event to nodes. Exercise the same match without opening or resizing a window.
# Run on 4.7 and 4.8, optionally with --setting display/window/size/enable_toggle_fullscreen_shortcut=false
# or --append with an [input] override.
func _init() -> void:
	var action := &"ui_toggle_fullscreen"
	var setting := "display/window/size/enable_toggle_fullscreen_shortcut"
	print("built in: ", InputMap.has_action(action), ", enabled: ", ProjectSettings.get_setting(setting))
	if InputMap.has_action(action):
		for binding in InputMap.action_get_events(action):
			print("binding: ", binding.as_text())
		var key := InputEventKey.new()
		key.pressed = true
		key.keycode = KEY_ENTER
		key.physical_keycode = KEY_ENTER
		print("Enter: ", key.is_action_pressed(action))
		key.alt_pressed = true
		print("Alt+Enter: ", key.is_action_pressed(action))
		key.alt_pressed = false
		key.keycode = KEY_F11
		key.physical_keycode = KEY_F11
		print("F11: ", key.is_action_pressed(action))
	quit()
