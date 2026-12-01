# What a paused tree does with input, and what a transparent overlay does to a button (rules L010, U001).
#
# B: which `_input` callbacks run while the tree is paused, by Process Mode.
# C: a button under a parent that is paused, always, or only when paused: does a click reach it?
# D: a full-size ColorRect over a button, on Stop, Pass and Ignore.
#
#   node tools/run-probe.mjs tools/probes/pause-and-clicks.gd --godot 4.2
extends SceneTree

class Recorder extends Node:
	var tag := ""
	func _input(event: InputEvent) -> void:
		if event is InputEventKey and event.pressed:
			print("  _input ran on ", tag)
	func _unhandled_input(event: InputEvent) -> void:
		if event is InputEventMouseButton and event.pressed:
			print("  _unhandled_input got the click on ", tag)

func click(at: Vector2) -> void:
	var ev := InputEventMouseButton.new()
	ev.button_index = MOUSE_BUTTON_LEFT
	ev.position = at
	ev.global_position = at
	ev.pressed = true
	root.push_input(ev)
	var up := InputEventMouseButton.new()
	up.button_index = MOUSE_BUTTON_LEFT
	up.position = at
	up.global_position = at
	up.pressed = false
	root.push_input(up)

func key() -> void:
	var ev := InputEventKey.new()
	ev.keycode = KEY_ESCAPE
	ev.pressed = true
	root.push_input(ev)

func _initialize() -> void:
	# B: which _input callbacks run while the tree is paused
	var a := Recorder.new(); a.tag = "inherit (pausable)"; root.add_child(a)
	var b := Recorder.new(); b.tag = "always"; b.process_mode = Node.PROCESS_MODE_ALWAYS; root.add_child(b)
	var c := Recorder.new(); c.tag = "when_paused"; c.process_mode = Node.PROCESS_MODE_WHEN_PAUSED; root.add_child(c)
	await process_frame
	print("B1: not paused, key pushed")
	key()
	paused = true
	print("B2: paused, key pushed")
	key()
	paused = false
	for n in [a, b, c]:
		n.queue_free()
	await process_frame

	# C: a button under a paused parent
	var panel := Control.new()
	panel.size = Vector2(800, 600)
	root.add_child(panel)
	var btn := Button.new()
	btn.text = "Resume"
	btn.position = Vector2(10, 10)
	btn.size = Vector2(100, 40)
	panel.add_child(btn)
	btn.pressed.connect(func(): print("  button pressed"))
	await process_frame
	print("C1: not paused, click on the button")
	click(Vector2(50, 30))
	paused = true
	print("C2: paused, panel inherits (pausable), click on the button")
	click(Vector2(50, 30))
	panel.process_mode = Node.PROCESS_MODE_ALWAYS
	print("C3: paused, panel is always, click on the button")
	click(Vector2(50, 30))
	panel.process_mode = Node.PROCESS_MODE_WHEN_PAUSED
	print("C4: paused, panel is when_paused, click on the button")
	click(Vector2(50, 30))
	paused = false
	print("C5: not paused, panel is when_paused, click on the button")
	click(Vector2(50, 30))
	panel.queue_free()
	await process_frame

	# D: a full-rect ColorRect over a button
	var holder := Control.new()
	holder.size = Vector2(800, 600)
	holder.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(holder)
	var btn2 := Button.new()
	btn2.text = "Play"
	btn2.position = Vector2(10, 10)
	btn2.size = Vector2(100, 40)
	holder.add_child(btn2)
	btn2.pressed.connect(func(): print("  play button pressed"))
	var overlay := ColorRect.new()
	overlay.color = Color(0, 0, 0, 0)
	overlay.set_anchors_preset(Control.PRESET_FULL_RECT)
	overlay.size = Vector2(800, 600)
	holder.add_child(overlay)
	var watcher := Recorder.new(); watcher.tag = "watcher"; root.add_child(watcher)
	await process_frame
	print("D1: overlay with default mouse_filter (", overlay.mouse_filter, "), click on the button")
	click(Vector2(50, 30))
	print("D1b: same overlay, click on empty space (unhandled input listener present)")
	click(Vector2(400, 300))
	overlay.mouse_filter = Control.MOUSE_FILTER_PASS
	print("D2: overlay with MOUSE_FILTER_PASS, click on the button")
	click(Vector2(50, 30))
	overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	print("D3: overlay with MOUSE_FILTER_IGNORE, click on the button")
	click(Vector2(50, 30))
	print("D3b: same, click on empty space")
	click(Vector2(400, 300))
	print("done")
	quit()
