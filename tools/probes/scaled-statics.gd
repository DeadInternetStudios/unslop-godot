# Scaled static bodies and shapes in 3D and 2D, the way level builders make floors and walls (rule Y002).
#
# Drops a small RigidBody on top of a static shape that was scaled on the body or on the shape
# node, and reads where the ball comes to rest. The label says where a correctly scaled shape
# would hold it.
#
#   node tools/run-probe.mjs tools/probes/scaled-statics.gd --godot 4.2
extends SceneTree

var holder2: Node2D
var holder3: Node3D

func shape3(kind: String) -> Shape3D:
	match kind:
		"box":
			var b := BoxShape3D.new()
			b.size = Vector3(1, 1, 1)
			return b
		"sphere":
			var s := SphereShape3D.new()
			s.radius = 0.5
			return s
		"capsule":
			var c := CapsuleShape3D.new()
			c.radius = 0.5
			c.height = 2.0
			return c
		"cylinder":
			var c := CylinderShape3D.new()
			c.radius = 0.5
			c.height = 1.0
			return c
	return null

func settle3(label: String, kind: String, body_scale: Vector3, shape_scale: Vector3, expect: float) -> void:
	var st := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	cs.shape = shape3(kind)
	cs.scale = shape_scale
	st.add_child(cs)
	st.scale = body_scale
	holder3.add_child(st)
	var ball := RigidBody3D.new()
	var bcs := CollisionShape3D.new()
	var bs := SphereShape3D.new()
	bs.radius = 0.1
	bcs.shape = bs
	ball.add_child(bcs)
	ball.position = Vector3(0.0, 6, 0.0)
	holder3.add_child(ball)
	for i in 180:
		await physics_frame
	print("  ", label, ": ball rests at y=", snapped(ball.position.y, 0.01), " (expect ", expect, ")")
	ball.queue_free()
	st.queue_free()
	await physics_frame

func settle2(label: String, kind: String, body_scale: Vector2, shape_scale: Vector2, expect: float) -> void:
	var st := StaticBody2D.new()
	var cs := CollisionShape2D.new()
	match kind:
		"rect":
			var r := RectangleShape2D.new()
			r.size = Vector2(20, 20)
			cs.shape = r
		"circle":
			var c := CircleShape2D.new()
			c.radius = 10.0
			cs.shape = c
		"capsule":
			var c := CapsuleShape2D.new()
			c.radius = 10.0
			c.height = 40.0
			cs.shape = c
	cs.scale = shape_scale
	st.add_child(cs)
	st.scale = body_scale
	st.position = Vector2(0, 200)
	holder2.add_child(st)
	var ball := RigidBody2D.new()
	var bcs := CollisionShape2D.new()
	var bs := CircleShape2D.new()
	bs.radius = 5.0
	bcs.shape = bs
	ball.add_child(bcs)
	ball.position = Vector2(0, 0)
	holder2.add_child(ball)
	for i in 240:
		await physics_frame
	print("  ", label, ": ball rests at y=", snapped(ball.position.y, 0.1), " (expect ", expect, ")")
	ball.queue_free()
	st.queue_free()
	await physics_frame

func _initialize() -> void:
	holder2 = Node2D.new()
	holder3 = Node3D.new()
	root.add_child(holder2)
	root.add_child(holder3)
	await process_frame
	await physics_frame

	print("3D, small ball (radius 0.1) dropped on a scaled static shape at the origin")
	await settle3("box 1x1x1, body scale (20, 1, 20)", "box", Vector3(20, 1, 20), Vector3.ONE, 0.6)
	await settle3("box 1x1x1, shape scale (20, 1, 20)", "box", Vector3.ONE, Vector3(20, 1, 20), 0.6)
	await settle3("box 1x1x1, body scale (1, 4, 1)", "box", Vector3(1, 4, 1), Vector3.ONE, 2.1)
	await settle3("box 1x1x1, body scale 3 (uniform)", "box", Vector3(3, 3, 3), Vector3.ONE, 1.6)
	await settle3("sphere r 0.5, body scale (4, 1, 4)", "sphere", Vector3(4, 1, 4), Vector3.ONE, 0.6)
	await settle3("sphere r 0.5, body scale (1, 3, 1)", "sphere", Vector3(1, 3, 1), Vector3.ONE, 1.6)
	await settle3("sphere r 0.5, shape scale (1, 3, 1)", "sphere", Vector3.ONE, Vector3(1, 3, 1), 1.6)
	await settle3("capsule r 0.5 h 2, body scale (1, 2, 1)", "capsule", Vector3(1, 2, 1), Vector3.ONE, 2.1)
	await settle3("capsule r 0.5 h 2, body scale (3, 1, 3)", "capsule", Vector3(3, 1, 3), Vector3.ONE, 1.1)
	await settle3("cylinder r 0.5 h 1, body scale (4, 1, 4)", "cylinder", Vector3(4, 1, 4), Vector3.ONE, 0.6)
	await settle3("cylinder r 0.5 h 1, body scale (1, 3, 1)", "cylinder", Vector3(1, 3, 1), Vector3.ONE, 1.6)

	print("2D, small ball (radius 5) dropped from y=0 on a scaled static shape centred at y=200")
	await settle2("rect 20x20, body scale (10, 1)", "rect", Vector2(10, 1), Vector2.ONE, 185.0)
	await settle2("rect 20x20, shape scale (10, 1)", "rect", Vector2.ONE, Vector2(10, 1), 185.0)
	await settle2("rect 20x20, body scale (1, 4)", "rect", Vector2(1, 4), Vector2.ONE, 155.0)
	await settle2("circle r 10, body scale (10, 1)", "circle", Vector2(10, 1), Vector2.ONE, 185.0)
	await settle2("circle r 10, body scale (1, 3)", "circle", Vector2(1, 3), Vector2.ONE, 165.0)
	await settle2("capsule r 10 h 40, body scale (1, 2)", "capsule", Vector2(1, 2), Vector2.ONE, 155.0)
	await settle2("capsule r 10 h 40, body scale (3, 1)", "capsule", Vector2(3, 1), Vector2.ONE, 175.0)
	print("done")
	quit()
