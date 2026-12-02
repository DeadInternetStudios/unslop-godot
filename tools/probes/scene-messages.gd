# What the engine prints for a broken scene, path or lookup (rules F001, F002, R002, R003, R012, V008; docs/phase0.md section 3b).
#
# Each case writes a small scene or script into the probe's own project, loads it and prints what
# came back. Everything goes to the error stream, so the lines of this script and the engine's own
# messages (ERROR, WARNING, SCRIPT ERROR) keep the order they happened in.
#
#   node tools/run-probe.mjs tools/probes/scene-messages.gd --godot 4.2
#
# Measured on 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8-rc1: docs/phase0.md section 3b has the answers.

extends SceneTree


func _say(text: String) -> void:
	printerr(text)


func _write(path: String, text: String) -> void:
	var file := FileAccess.open(path, FileAccess.WRITE)
	file.store_string(text)
	file.close()


func _scene(label: String, text: String) -> Node:
	_say("--- " + label)
	_write("res://case.tscn", text)
	var packed = ResourceLoader.load("res://case.tscn", "", ResourceLoader.CACHE_MODE_IGNORE)
	if packed == null:
		_say("load gave null")
		return null
	var root: Node = packed.instantiate()
	_say("loaded, root " + root.name + " (" + root.get_class() + ")")
	return root


func _children(root: Node) -> void:
	for child in root.get_children():
		_say("  child " + str(child.name) + " " + child.get_class() + " at " + str(child.position))


func _script(label: String, source: String) -> GDScript:
	_say("--- " + label)
	var script := GDScript.new()
	script.source_code = source
	_say("reload gave " + str(script.reload()) + " (0 loads, 43 does not)")
	return script


func _initialize() -> void:
	quit()
	_say("version " + Engine.get_version_info()["string"])

	var ghost := _scene("F001 a parent that is not there", "[gd_scene format=3]\n\n[node name=\"Root\" type=\"Node2D\"]\n\n[node name=\"Child\" type=\"Node2D\" parent=\"Ghost\"]\n")
	if ghost:
		_children(ghost)
		ghost.free()

	var twins := _scene("F001 two siblings with one name", "[gd_scene format=3]\n\n[node name=\"Root\" type=\"Node2D\"]\n\n[node name=\"Twin\" type=\"Node2D\" parent=\".\"]\nposition = Vector2(1, 0)\n\n[node name=\"Twin\" type=\"Node2D\" parent=\".\"]\nposition = Vector2(2, 0)\n")
	if twins:
		_children(twins)
		twins.free()

	var lost := _scene("F002 a resource path with no file", "[gd_scene load_steps=2 format=3]\n\n[ext_resource type=\"Texture2D\" path=\"res://missing.png\" id=\"1_a\"]\n\n[node name=\"Root\" type=\"Sprite2D\"]\ntexture = ExtResource(\"1_a\")\n")
	if lost:
		_say("  texture is " + str(lost.texture))
		lost.free()

	var unknown_ext := _scene("F002 an ExtResource nobody declared", "[gd_scene format=3]\n\n[node name=\"Root\" type=\"Sprite2D\"]\ntexture = ExtResource(\"9_nope\")\n")
	if unknown_ext:
		unknown_ext.free()

	var unknown_sub := _scene("F002 a SubResource nobody declared", "[gd_scene format=3]\n\n[node name=\"Root\" type=\"CollisionShape2D\"]\nshape = SubResource(\"nope\")\n")
	if unknown_sub:
		unknown_sub.free()

	var alias := _scene("V008 a Godot 3 class name in a scene", "[gd_scene format=3]\n\n[node name=\"Root\" type=\"KinematicBody2D\"]\n")
	if alias:
		alias.free()

	var old_header := _scene("V008 format=2 over Godot 4 content", "[gd_scene load_steps=1 format=2]\n\n[node name=\"Root\" type=\"Node2D\"]\n")
	if old_header:
		old_header.free()

	_say("--- R012 load() of a file that is not there")
	var missing = load("res://nope.png")
	_say("load gave " + str(missing))

	_script("R012 preload() of a file that is not there", "extends Node\nconst A = preload(\"res://nope.gd\")\n")

	# The node cases need a tree that is running: one frame has to pass first. `quit()` above ends the run after that frame.
	await process_frame

	var lookup := _script("R003 a node path that matches nothing", "extends Node\nfunc f():\n\treturn $Missing\n")
	var main := Node.new()
	main.name = "Main"
	main.set_script(lookup)
	root.add_child(main)
	_say("call gave " + str(main.call("f")))
	main.free()

	var input := _script("R002 an input action that is not in the project", "extends Node\nfunc f():\n\treturn [Input.is_action_pressed(\"nope\"), Input.get_vector(\"a\", \"b\", \"c\", \"d\")]\n")
	var asker := Node.new()
	asker.set_script(input)
	root.add_child(asker)
	_say("call gave " + str(asker.call("f")))
	asker.free()

	_say("done")
