# Godot 3 names, and a few more, that the official demos still use (rules V003, V004, V013, A001; docs/proofs.md).
#
# The scanner says each of these is not in Godot 4. This asks the engine, three ways:
#   - does the class have the method or property (ClassDB), does a call on it run;
#   - does a script that uses the name load: its source text goes through `reload()`, which says
#     0 for a script that parses and 43 for one that does not;
#   - does the line stop when it runs. A property that is missing on a typed variable is only a
#     parse warning, so that script loads and the line fails later. Each such line is in a function
#     of its own, so one error does not hide the next. `quit()` comes first and ends the run.
#
#   node tools/run-probe.mjs tools/probes/stale-names.gd --godot 4.2
#
# Measured on 4.2.2, 4.7.2 and 4.8-rc1, same answers: change_scene, find_node and set_network_peer
# do not exist; Array.remove fails and Array.remove_at does not; deg2rad, Engine.editor_hint,
# `extends RigidDynamicBody3D` and get_gravity() in an XROrigin3D script do not load; the
# KinematicCollision2D.collider read, the AcceptDialog.window_title write and the
# PathFollow3D.unit_offset write each stop with "Invalid ... index" (4.2.2) or "Invalid access to
# / assignment of property or key" (4.7.2 and later). get_gravity() in a CharacterBody3D script
# loads on 4.7.2 and 4.8-rc1; on 4.2.2 it does not, the method came in 4.3.
extends SceneTree


func _loads(label: String, source: String) -> void:
	var script := GDScript.new()
	script.source_code = source
	print("script ", label, " reload=", script.reload(), " (0 loads, 43 does not)")


func _has_property(cls: String, property: String) -> bool:
	for info in ClassDB.class_get_property_list(cls):
		if info["name"] == property:
			return true
	return false


func _read_collider() -> void:
	var collision = KinematicCollision2D.new()
	var value = collision.collider
	print("not reached: ", value)


func _write_window_title() -> void:
	var dialog = AcceptDialog.new()
	dialog.window_title = "x"
	print("not reached")


func _write_unit_offset() -> void:
	var follow = PathFollow3D.new()
	follow.unit_offset = 0.75
	print("not reached")


func _init() -> void:
	quit()
	print("version ", Engine.get_version_info()["string"])

	for pair in [
		["SceneTree", "change_scene"], ["SceneTree", "change_scene_to_file"],
		["Node", "find_node"], ["Node", "find_child"],
		["MultiplayerAPI", "set_network_peer"], ["SceneMultiplayer", "set_network_peer"], ["MultiplayerAPI", "set_multiplayer_peer"],
	]:
		print(pair[0], ".", pair[1], "() exists: ", ClassDB.class_has_method(pair[0], pair[1]))
	for pair in [["KinematicCollision2D", "collider"], ["AcceptDialog", "window_title"], ["Window", "title"], ["PathFollow3D", "unit_offset"], ["PathFollow3D", "progress_ratio"]]:
		print(pair[0], ".", pair[1], " is a property: ", _has_property(pair[0], pair[1]))

	var expression := Expression.new()
	for call in ["a.remove(0)", "a.remove_at(0)"]:
		expression.parse(call, ["a"])
		expression.execute([[1, 2, 3]], null, false)
		print("Array ", call, " failed: ", expression.has_execute_failed())

	_loads("control: Engine.is_editor_hint()", "extends Node\nfunc f():\n\treturn Engine.is_editor_hint()\n")
	_loads("Engine.editor_hint", "extends Node\nfunc f():\n\treturn Engine.editor_hint\n")
	_loads("deg2rad()", "extends Node\nfunc f():\n\treturn deg2rad(90)\n")
	_loads("extends RigidDynamicBody3D", "extends RigidDynamicBody3D\n")
	_loads("get_gravity() in an XROrigin3D script", "extends XROrigin3D\nfunc f():\n\treturn get_gravity()\n")
	_loads("get_gravity() in a CharacterBody3D script", "extends CharacterBody3D\nfunc f():\n\treturn get_gravity()\n")

	_read_collider()
	_write_window_title()
	_write_unit_offset()
	print("done")
