# Which space a mouse position is in (rule I004).
#
# Puts a Camera2D at (500, 300), feeds the viewport a mouse motion event at (100, 50) and reads the
# mouse position three ways: the viewport's own, a Node2D's get_global_mouse_position() and a
# Control's get_local_mouse_position() under the camera. Without a camera the first two agree.
#
#   node tools/run-probe.mjs tools/probes/mouse-space.gd --godot 4.2
extends SceneTree

func feed(at: Vector2) -> void:
	var ev := InputEventMouseMotion.new()
	ev.position = at
	ev.global_position = at
	root.push_input(ev, true)

func _initialize() -> void:
	var world := Node2D.new()
	root.add_child(world)
	var marker := Node2D.new()
	marker.position = Vector2(300, 200)
	world.add_child(marker)
	await process_frame
	feed(Vector2(100, 50))
	await process_frame
	await process_frame
	print("no camera: viewport ", root.get_mouse_position(), ", get_global_mouse_position ", marker.get_global_mouse_position(), ", get_local_mouse_position ", marker.get_local_mouse_position())
	print("  viewport size ", root.get_visible_rect().size)

	var cam := Camera2D.new()
	cam.position = Vector2(500, 300)
	world.add_child(cam)
	cam.make_current()
	await process_frame
	await process_frame
	feed(Vector2(100, 50))
	await process_frame
	await process_frame
	print("camera at (500, 300): viewport ", root.get_mouse_position(), ", get_global_mouse_position ", marker.get_global_mouse_position(), ", get_local_mouse_position ", marker.get_local_mouse_position())
	print("  canvas transform origin ", marker.get_canvas_transform().origin, ", the point under the cursor is the world position the camera maps there")

	var cam_pos := Vector2(500, 300)
	var half := root.get_visible_rect().size / 2.0
	print("  expected world position of a click at (100, 50): ", cam_pos - half + Vector2(100, 50))

	var ui := CanvasLayer.new()
	root.add_child(ui)
	var ctrl := Control.new()
	ui.add_child(ctrl)
	await process_frame
	feed(Vector2(100, 50))
	await process_frame
	await process_frame
	print("a Control in a CanvasLayer: get_global_mouse_position ", ctrl.get_global_mouse_position(), ", viewport ", root.get_mouse_position())
	print("done")
	quit()
