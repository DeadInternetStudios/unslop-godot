# Which Control classes take a click by default (rule U001).
#
# Lists every instantiable Control class by its default Mouse > Filter (Stop, Pass, Ignore), then
# puts a full-size node of each common kind over a listener and prints whether `_unhandled_input`
# still heard the click.
#
#   node tools/run-probe.mjs tools/probes/mouse-filter.gd --godot 4.2
extends SceneTree

class Watcher extends Node:
	var got := false
	func _unhandled_input(event: InputEvent) -> void:
		if event is InputEventMouseButton and event.pressed:
			got = true

func click(at: Vector2) -> void:
	var ev := InputEventMouseButton.new()
	ev.button_index = MOUSE_BUTTON_LEFT
	ev.position = at
	ev.global_position = at
	ev.pressed = true
	root.push_input(ev)

func _initialize() -> void:
	var names := ClassDB.get_inheriters_from_class("Control")
	names.sort()
	var stop := []
	var pass_ := []
	var ignore := []
	for n in names:
		if n.begins_with("Editor") or not ClassDB.can_instantiate(n):
			continue
		var o = ClassDB.instantiate(n)
		if o == null:
			continue
		match o.mouse_filter:
			0: stop.append(n)
			1: pass_.append(n)
			2: ignore.append(n)
		o.free()
	print("STOP: ", ", ".join(stop))
	print("PASS: ", ", ".join(pass_))
	print("IGNORE: ", ", ".join(ignore))

	# Does a full-rect node of each kind take a click meant for the game?
	for kind in ["Control", "Panel", "ColorRect", "TextureRect", "Label", "VBoxContainer", "MarginContainer", "CenterContainer", "PanelContainer", "NinePatchRect", "RichTextLabel", "HBoxContainer"]:
		var w := Watcher.new()
		root.add_child(w)
		var c: Control = ClassDB.instantiate(kind)
		c.size = Vector2(800, 600)
		root.add_child(c)
		await process_frame
		click(Vector2(400, 300))
		print("full-rect ", kind, " (mouse_filter ", c.mouse_filter, "): unhandled input ", "reached" if w.got else "blocked")
		c.queue_free()
		w.queue_free()
		await process_frame
	print("done")
	quit()
