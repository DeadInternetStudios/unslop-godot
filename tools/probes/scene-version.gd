# Run with tools/run-probe.mjs on 4.7.2 and 4.8. A successful load can still lose a
# setting, and a property missing from the class reference may still round-trip.
extends SceneTree

func _initialize() -> void:
	var file := FileAccess.open("res://version.tscn", FileAccess.WRITE)
	file.store_string("""[gd_scene format=3]

[sub_resource type="AudioStreamWAV" id="1"]

[sub_resource type="Theme" id="2"]
Button/sounds/hover_sound = SubResource("1")

[node name="Score" type="Label"]
resize_font_to_fit = true

[node name="Spark" type="Trail3D" parent="."]

[node name="Start" type="Button" parent="."]
theme = SubResource("2")
theme_override_sounds/pressed_sound = SubResource("1")
""")
	file.close()
	var scene = load("res://version.tscn")
	if scene:
		var root_node = scene.instantiate()
		print("resize_font_to_fit: ", root_node.get("resize_font_to_fit"))
		print("Trail3D node: ", root_node.get_child(0).get_class())
		var button = root_node.get_node("Start")
		print("Theme sound: ", button.theme.get("Button/sounds/hover_sound") is AudioStream)
		print("Override: ", button.get("theme_override_sounds/pressed_sound") is AudioStream)
		root_node.free()

	file = FileAccess.open("res://group.tres", FileAccess.WRITE)
	file.store_string("""[gd_resource type="VisualShaderGroup" format=3]

[resource]
group_name = "Noise"
""")
	file.close()
	var group = load("res://group.tres")
	print("VisualShaderGroup: ", group.get_class() if group else "not loaded")

	var blend := AnimationNodeBlendSpace2D.new()
	blend.auto_triangles = false
	for point in [Vector2.ZERO, Vector2.RIGHT, Vector2.UP]:
		blend.add_blend_point(AnimationNodeAnimation.new(), point, -1, "point%s" % blend.get_blend_point_count())
	blend.add_triangle(0, 1, 2)
	ResourceSaver.save(blend, "res://blend.tres")
	var restored = ResourceLoader.load("res://blend.tres", "", ResourceLoader.CACHE_MODE_IGNORE)
	print("Stored triangles: ", "triangles = PackedInt32Array(0, 1, 2)" in FileAccess.get_file_as_string("res://blend.tres"))
	print("Loaded triangles: ", restored.get("triangles"), " count: ", restored.get_triangle_count())
	quit()
