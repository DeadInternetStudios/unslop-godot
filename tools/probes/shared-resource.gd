# A resource written in a scene is one object for every instance of that scene (rule K001).
#
# Packs a scene whose node has a shape and a shader material, makes two instances and changes the
# resource through one of them. Then the same with resource_local_to_scene turned on, and with
# duplicate() in the instance, which are the two ways out. The last two runs write the material to a
# .tres file first, so the scene points to a file instead of holding the material itself: the file is
# loaded once and every instance gets the same object, unless the flag is saved inside the file.
#
#   node tools/run-probe.mjs tools/probes/shared-resource.gd --godot 4.2
extends SceneTree

const SHADER_CODE := "shader_type canvas_item;\nuniform float flash = 0.0;\nvoid fragment() { COLOR.rgb += vec3(flash); }\n"

func build(local: bool, file: String = "") -> PackedScene:
	var holder := Node2D.new()
	holder.name = "Enemy"
	var shape_node := CollisionShape2D.new()
	shape_node.name = "Shape"
	var shape := RectangleShape2D.new()
	shape.size = Vector2(10, 10)
	shape.resource_local_to_scene = local
	shape_node.shape = shape
	holder.add_child(shape_node)
	shape_node.owner = holder
	var sprite := Sprite2D.new()
	sprite.name = "Sprite"
	var shader := Shader.new()
	shader.code = SHADER_CODE
	var mat := ShaderMaterial.new()
	mat.shader = shader
	mat.resource_local_to_scene = local
	if file != "":
		ResourceSaver.save(mat, file)
		mat = ResourceLoader.load(file, "", ResourceLoader.CACHE_MODE_IGNORE)
	sprite.material = mat
	holder.add_child(sprite)
	sprite.owner = holder
	var ps := PackedScene.new()
	ps.pack(holder)
	holder.free()
	return ps

func run(label: String, ps: PackedScene, duplicate_first: bool) -> void:
	var a := ps.instantiate()
	var b := ps.instantiate()
	root.add_child(a)
	root.add_child(b)
	if duplicate_first:
		for n in [a, b]:
			n.get_node("Shape").shape = n.get_node("Shape").shape.duplicate()
			n.get_node("Sprite").material = n.get_node("Sprite").material.duplicate()
	a.get_node("Shape").shape.size = Vector2(50, 50)
	a.get_node("Sprite").material.set_shader_parameter("flash", 1.0)
	var sb: Vector2 = b.get_node("Shape").shape.size
	var fb = b.get_node("Sprite").material.get_shader_parameter("flash")
	print(label, ": same shape object ", a.get_node("Shape").shape == b.get_node("Shape").shape, ", other instance's shape size ", sb, ", same material object ", a.get_node("Sprite").material == b.get_node("Sprite").material, ", other instance's flash ", fb)
	a.queue_free()
	b.queue_free()

func _initialize() -> void:
	create_timer(20.0).timeout.connect(quit)
	await process_frame
	run("resource in the scene, shared", build(false), false)
	run("resource_local_to_scene = true", build(true), false)
	run("duplicate() in each instance", build(false), true)
	run("material in a .tres file", build(false, "user://k001_shared.tres"), false)
	run("material in a .tres file saved with resource_local_to_scene = true", build(true, "user://k001_local.tres"), false)
	print("done")
	quit()
