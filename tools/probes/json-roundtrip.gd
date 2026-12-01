# What survives JSON.stringify and JSON.parse_string (rule K009).
#
# Writes a dictionary with an int, a Vector2, a Color, an int-keyed dictionary and an array,
# reads it back and prints each value's type. Then tries the ways code uses the results: a typed
# int variable, a match against an int, a Vector2 assigned from the parsed text, an int key.
#
#   node tools/run-probe.mjs tools/probes/json-roundtrip.gd --godot 4.2
extends SceneTree

func type_name(v) -> String:
	return type_string(typeof(v))

func assign_vector(d: Dictionary) -> void:
	var p: Vector2 = d["pos"]
	print("  assigned Vector2 from parsed value: ", p)

func assign_int(d: Dictionary) -> void:
	var n: int = d["level"]
	print("  assigned int from parsed value: ", n, " (", type_name(n), ")")

func assign_position(d: Dictionary) -> void:
	var n := Node2D.new()
	n.position = d["pos"]
	print("  Node2D.position from parsed value: ", n.position)

func _initialize() -> void:
	create_timer(20.0).timeout.connect(quit) # a runtime error ends the function it is in, not the process
	var data := {
		"level": 3,
		"hp": 7.5,
		"pos": Vector2(1, 2),
		"col": Color(1, 0, 0),
		"v3": Vector3(1, 2, 3),
		"items": {5: "sword"},
		"ids": [1, 2, 3],
	}
	var text := JSON.stringify(data)
	print("stringify: ", text)
	var back = JSON.parse_string(text)
	for k in back:
		print("  ", k, " -> ", back[k], " (", type_name(back[k]), ")")
	print("level == 3: ", back["level"] == 3, ", str(level): ", str(back["level"]))
	print("ids[0] type: ", type_name(back["ids"][0]))
	print("items has int key 5: ", back["items"].has(5), ", has \"5\": ", back["items"].has("5"))
	match back["level"]:
		3:
			print("  match 3 matched the parsed level")
		_:
			print("  match 3 did not match the parsed level")
	assign_int(back)
	assign_vector(back)
	assign_position(back)

	print("JSON.from_native exists: ", ClassDB.class_has_method("JSON", "from_native", true))
	var native_try := GDScript.new()
	native_try.source_code = "extends RefCounted\nfunc run(d):\n\tvar t := JSON.stringify(JSON.from_native(d))\n\treturn [t, JSON.to_native(JSON.parse_string(t))]\n"
	if native_try.reload() == OK:
		var r = native_try.new().run(data)
		var again = r[1]
		print("  from_native text: ", r[0])
		print("  to_native: pos ", again["pos"], " (", type_name(again["pos"]), "), level ", again["level"], " (", type_name(again["level"]), "), items key type ", type_name(again["items"].keys()[0]))

	var cfg := ConfigFile.new()
	cfg.set_value("save", "pos", Vector2(1, 2))
	cfg.set_value("save", "level", 3)
	var path := "user://k009.cfg"
	cfg.save(path)
	var cfg2 := ConfigFile.new()
	cfg2.load(path)
	print("ConfigFile: pos ", type_name(cfg2.get_value("save", "pos")), ", level ", type_name(cfg2.get_value("save", "level")))
	var vs := var_to_str(Vector2(1, 2))
	print("var_to_str: ", vs, " -> ", type_name(str_to_var(vs)))
	var kinds := {
		"Vector2i": Vector2i(1, 2), "Vector3i": Vector3i(1, 2, 3), "Vector4": Vector4(1, 2, 3, 4), "Vector4i": Vector4i(1, 2, 3, 4),
		"Rect2": Rect2(0, 0, 1, 1), "Rect2i": Rect2i(0, 0, 1, 1), "Transform2D": Transform2D.IDENTITY, "Transform3D": Transform3D.IDENTITY,
		"Basis": Basis.IDENTITY, "Quaternion": Quaternion.IDENTITY, "Plane": Plane(Vector3.UP, 0), "AABB": AABB(Vector3.ZERO, Vector3.ONE),
		"Projection": Projection.IDENTITY, "NodePath": ^"a/b", "StringName": &"x", "PackedVector2Array": PackedVector2Array([Vector2(1, 2)]),
		"PackedInt32Array": PackedInt32Array([1, 2]), "PackedStringArray": PackedStringArray(["a"]),
	}
	for k in kinds:
		print("kind ", k, " -> ", JSON.stringify(kinds[k]))
	print("done")
	quit()
