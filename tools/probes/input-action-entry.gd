extends SceneTree

# Does Godot read an [input] entry that was written by hand? run-probe.mjs adds
# input-action-entry.cfg to project.godot (--append), so the engine reads it at start up like any other.
# jump is the form the editor writes, with one key. move_left has two keys. tiny names only the key.


func _key(code: int) -> InputEventKey:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = true
	return event


func _init() -> void:
	for action in ["jump", "move_left", "tiny", "no_such_action"]:
		var known := InputMap.has_action(action)
		var count := InputMap.action_get_events(action).size() if known else -1
		print("%s: defined=%s keys=%d" % [action, known, count])
	print("space is jump: ", InputMap.event_is_action(_key(KEY_SPACE), "jump"))
	print("enter is jump: ", InputMap.event_is_action(_key(KEY_ENTER), "jump"))
	print("left is move_left: ", InputMap.event_is_action(_key(KEY_LEFT), "move_left"))
	print("a is move_left: ", InputMap.event_is_action(_key(KEY_A), "move_left"))
	print("space is tiny: ", InputMap.event_is_action(_key(KEY_SPACE), "tiny"))
	for action in ["jump", "move_left"]:
		for event in InputMap.action_get_events(action):
			print("%s key: %s" % [action, event.as_text()])
	quit()
