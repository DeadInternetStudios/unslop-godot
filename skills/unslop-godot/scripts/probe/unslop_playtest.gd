extends Node
# Loaded only on the throwaway copy. Use the same input route as a player:
# a pressed signal is evidence of a click, never something the test emits.
const PATIENCE := 180
const MAX_CONTROLS := 24

var _hit := ""
var _pressed := false
var _start := 0


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	# The dummy display can start with a 64 by 64 window. Lay the UI out at
	# the game's design size, irrespective of the machine running the test.
	get_tree().root.size = Vector2i(
		ProjectSettings.get_setting("display/window/size/viewport_width", 1152),
		ProjectSettings.get_setting("display/window/size/viewport_height", 648))
	_run.call_deferred()


func _run() -> void:
	var plan: Array = JSON.parse_string(FileAccess.get_file_as_string(OS.get_environment("UNSLOP_STEPS")))
	var results := []
	_start = Engine.get_process_frames()
	# Give containers time to sort their children before inspecting bounds.
	await get_tree().process_frame
	await get_tree().process_frame
	if get_tree().current_scene == null:
		push_error("No current scene at playtest startup.")
		get_tree().quit(2)
		return
	for item in plan:
		var result: Dictionary = await _perform(item.verb, item.value)
		result.step = item.verb + " " + item.value
		result.frame = Engine.get_process_frames() - _start
		results.append(result)
		if not result.ok:
			break
	var file := FileAccess.open(OS.get_environment("UNSLOP_RESULT"), FileAccess.WRITE)
	if file == null:
		get_tree().quit(2)
		return
	file.store_string(JSON.stringify({"steps": results, "screen": _screen()}))
	file.close()
	get_tree().quit()


func _scene() -> String:
	var current := get_tree().current_scene
	return current.scene_file_path if current != null else ""


func _controls() -> Array[Control]:
	var controls: Array[Control] = []
	var stack: Array[Node] = [get_tree().root]
	while not stack.is_empty():
		var node: Node = stack.pop_back()
		if node is Viewport and node != get_tree().root:
			continue
		if node is Control and node.is_visible_in_tree() and not node.is_queued_for_deletion():
			controls.append(node)
		for child in node.get_children():
			stack.append(child)
	controls.reverse()
	return controls


func _text(node: Control) -> String:
	if node is Button or node is Label or node is LinkButton:
		return node.text
	if node is RichTextLabel:
		return node.get_parsed_text()
	return ""


func _screen() -> Dictionary:
	var items := []
	var omitted := 0
	for node in _controls():
		if not node is BaseButton and not node is Label and not node is RichTextLabel:
			continue
		if items.size() >= MAX_CONTROLS:
			omitted += 1
			continue
		var text := _text(node)
		items.append({
			"type": node.get_class(), "path": str(node.get_path()),
			"text": text if text.length() <= 160 else text.left(159) + "…",
			"disabled": node is BaseButton and node.disabled,
		})
	return {"scene": _scene(), "paused": get_tree().paused, "controls": items, "omitted": omitted}


func _perform(verb: String, value: String) -> Dictionary:
	if verb == "wait":
		for _frame in range(int(value)):
			await get_tree().process_frame
		return {"ok": true, "detail": "waited %s frames" % value}
	if verb == "press":
		if not InputMap.has_action(value):
			return {"ok": false, "detail": "No such InputMap action in the running game."}
		for down in [true, false]:
			var event := InputEventAction.new()
			event.action = value
			event.pressed = down
			if down:
				Input.action_press(value)
			else:
				Input.action_release(value)
			get_tree().root.push_input(event, true)
			await get_tree().process_frame
		return {"ok": true, "detail": "sent an action press and release"}
	var seen := {}
	var appeared := PackedStringArray()
	for attempt in range(PATIENCE + 1):
		if attempt > 0:
			await get_tree().process_frame
		if verb == "scene":
			if _scene() == value:
				return {"ok": true, "detail": "current scene matches"}
		elif verb == "paused":
			if get_tree().paused == (value == "true"):
				return {"ok": true, "detail": "pause state matches"}
		else:
			var matches: Array[Control] = []
			for node in _controls():
				if verb == "click" and not node is BaseButton:
					continue
				var target := str(node.get_path()) if value.begins_with("/root/") else _text(node)
				if target == value:
					matches.append(node)
				# A brief prompt can disappear before the final screen is inspected.
				elif verb == "see" and not value.begins_with("/root/") and not target.is_empty() and seen.size() < 64:
					var short_text := target.left(80)
					if not seen.has(short_text):
						seen[short_text] = true
						if attempt > 0 and appeared.size() < 5:
							appeared.append(JSON.stringify(short_text))
			if matches.is_empty():
				continue
			if verb == "see":
				return {"ok": true, "detail": str(matches[0].get_path())}
			if matches.size() > 1:
				return {"ok": false, "detail": "Ambiguous button. Use its path, e.g. %s or %s." % [matches[0].get_path(), matches[1].get_path()]}
			var button: BaseButton = matches[0]
			if button.disabled or not button.can_process() or not button.size.x or not button.size.y:
				if attempt < PATIENCE:
					continue
				var reason := "disabled" if button.disabled else "unable to process input (check Process Mode and pause state)"
				if not button.size.x or not button.size.y:
					reason = "zero size"
				return {"ok": false, "detail": "%s is %s." % [button.get_path(), reason]}
			return await _click(button)
	var detail := "No match after %d frames." % PATIENCE
	if not appeared.is_empty():
		detail += " Text that appeared while waiting included " + ", ".join(appeared) + "."
	else:
		detail += " Check the scene and UI below."
	return {"ok": false, "detail": detail}


func _on_pressed() -> void:
	_pressed = true


func _on_gui_input(event: InputEvent, path: String) -> void:
	if event is InputEventMouseButton and event.pressed and _hit.is_empty():
		_hit = path


func _click(button: BaseButton) -> Dictionary:
	var path := str(button.get_path())
	var center := button.get_global_transform_with_canvas() * (button.size / 2.0)
	var viewport := get_tree().root
	if not viewport.get_visible_rect().has_point(center):
		return {"ok": false, "detail": "%s has its center %s outside the viewport %s." % [path, center, viewport.get_visible_rect()]}
	_pressed = false
	_hit = ""
	var motion := InputEventMouseMotion.new()
	motion.position = center
	motion.global_position = center
	viewport.push_input(motion, true)
	if not is_instance_valid(button) or not button.is_inside_tree():
		return {"ok": false, "detail": "%s disappeared on hover." % path}
	button.pressed.connect(_on_pressed)
	var watched := _controls()
	for node in watched:
		node.gui_input.connect(_on_gui_input.bind(str(node.get_path())))
	for down in [true, false]:
		var mouse := InputEventMouseButton.new()
		mouse.button_index = MOUSE_BUTTON_LEFT
		mouse.button_mask = MOUSE_BUTTON_MASK_LEFT if down else 0
		mouse.position = center
		mouse.global_position = center
		mouse.pressed = down
		viewport.push_input(mouse, true)
	if is_instance_valid(button) and button.pressed.is_connected(_on_pressed):
		button.pressed.disconnect(_on_pressed)
	for node in watched:
		if is_instance_valid(node) and node.gui_input.is_connected(_on_gui_input):
			node.gui_input.disconnect(_on_gui_input)
	await get_tree().process_frame
	await get_tree().process_frame
	if _pressed:
		return {"ok": true, "detail": "%s emitted pressed" % path}
	var detail := "%s did not emit pressed." % path
	if not _hit.is_empty():
		detail += " %s received the mouse press." % _hit
	else:
		detail += " Check mouse filtering and input handlers."
	return {"ok": false, "detail": detail}
