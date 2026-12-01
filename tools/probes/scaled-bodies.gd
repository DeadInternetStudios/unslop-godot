# What scale does to bodies that really collide (rule Y002); scaled-shapes.gd only shot rays.
#
# Drops a RigidBody on a floor and moves a CharacterBody into one with move_and_collide, for body
# and shape scales of 1, 2, 0.5, non-uniform and negative, and reports where each ends up. The
# expected numbers are in the labels: they are what a shape of the scaled size would give.
#
#   node tools/run-probe.mjs tools/probes/scaled-bodies.gd --godot 4.2
#
# The 3D numbers depend on the 3D physics engine of the project. Without a setting (what DEFAULT
# means on 4.2 to 4.8) it is GodotPhysics3D; for Jolt Physics, which 4.4 and later can use:
#
#   node tools/run-probe.mjs tools/probes/scaled-bodies.gd --godot 4.7 --setting "physics/3d/physics_engine=Jolt Physics"
#
# Measured: GodotPhysics3D drops the scale of a RigidBody3D (the shapes stay as they were, the scale
# reads 1 afterwards); Jolt keeps a uniform body scale and scales the shapes with it, and prints an
# error for a scale that is not the same on all axes ("not supported by Jolt Physics for this
# shape/body"), treating it as a uniform one. 2D is the same on every engine measured.
extends SceneTree

var holder2: Node2D
var holder3: Node3D

func floor2() -> StaticBody2D:
	var f := StaticBody2D.new()
	f.position = Vector2(0, 110)
	var cs := CollisionShape2D.new()
	var r := RectangleShape2D.new()
	r.size = Vector2(1000, 20)
	cs.shape = r
	f.add_child(cs)
	return f

func floor3() -> StaticBody3D:
	var f := StaticBody3D.new()
	f.position = Vector3(0, -0.5, 0)
	var cs := CollisionShape3D.new()
	var b := BoxShape3D.new()
	b.size = Vector3(100, 1, 100)
	cs.shape = b
	f.add_child(cs)
	return f

func circle2(radius: float) -> CollisionShape2D:
	var cs := CollisionShape2D.new()
	var c := CircleShape2D.new()
	c.radius = radius
	cs.shape = c
	return cs

func sphere3(radius: float) -> CollisionShape3D:
	var cs := CollisionShape3D.new()
	var s := SphereShape3D.new()
	s.radius = radius
	cs.shape = s
	return cs

func drop2(label: String, body_scale: Vector2, shape_scale: Vector2) -> void:
	var f := floor2()
	holder2.add_child(f)
	var ball := RigidBody2D.new()
	var cs := circle2(10.0)
	cs.scale = shape_scale
	ball.add_child(cs)
	ball.scale = body_scale
	ball.position = Vector2(0, 0)
	holder2.add_child(ball)
	for i in 120:
		await physics_frame
	print("  RigidBody2D ", label, ": rests at y=", snapped(ball.position.y, 0.1), ", scale afterwards ", ball.scale)
	ball.queue_free()
	f.queue_free()
	await physics_frame

func slide2(label: String, body_scale: Vector2, shape_scale: Vector2, dir: Vector2) -> void:
	var f := floor2()
	holder2.add_child(f)
	var cb := CharacterBody2D.new()
	var cs := circle2(10.0)
	cs.scale = shape_scale
	cb.add_child(cs)
	cb.scale = body_scale
	cb.position = Vector2(0, 0)
	holder2.add_child(cb)
	await physics_frame
	await physics_frame
	var c := cb.move_and_collide(Vector2(0, 300))
	print("  CharacterBody2D ", label, ": travels ", "no collision" if c == null else str(snapped(c.get_travel().length(), 0.1)))
	cb.queue_free()
	f.queue_free()
	await physics_frame

func wall2(label: String, body_scale: Vector2) -> void:
	var w := StaticBody2D.new()
	w.position = Vector2(110, 0)
	var cs := CollisionShape2D.new()
	var r := RectangleShape2D.new()
	r.size = Vector2(20, 1000)
	cs.shape = r
	w.add_child(cs)
	holder2.add_child(w)
	var cb := CharacterBody2D.new()
	var shape := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = Vector2(20, 20)
	shape.shape = rect
	cb.add_child(shape)
	cb.scale = body_scale
	holder2.add_child(cb)
	await physics_frame
	await physics_frame
	var c := cb.move_and_collide(Vector2(300, 0))
	print("  CharacterBody2D box ", label, ", moving right to a wall at x=100: travels ", "no collision" if c == null else str(snapped(c.get_travel().length(), 0.1)))
	cb.queue_free()
	w.queue_free()
	await physics_frame

func drop3(label: String, body_scale: Vector3, shape_scale: Vector3, at_x: float = 0.0) -> void:
	var f := floor3()
	holder3.add_child(f)
	var ball := RigidBody3D.new()
	var cs := sphere3(1.0)
	cs.scale = shape_scale
	ball.add_child(cs)
	ball.scale = body_scale
	ball.position = Vector3(at_x, 5, 0)
	holder3.add_child(ball)
	for i in 150:
		await physics_frame
	print("  RigidBody3D ", label, ": rests at y=", snapped(ball.position.y, 0.01), ", scale afterwards ", ball.scale)
	ball.queue_free()
	f.queue_free()
	await physics_frame

func slide3(label: String, body_scale: Vector3, shape_scale: Vector3) -> void:
	var f := floor3()
	holder3.add_child(f)
	var cb := CharacterBody3D.new()
	var cs := sphere3(1.0)
	cs.scale = shape_scale
	cb.add_child(cs)
	cb.scale = body_scale
	cb.position = Vector3(0, 5, 0)
	holder3.add_child(cb)
	await physics_frame
	await physics_frame
	var c := cb.move_and_collide(Vector3(0, -20, 0))
	print("  CharacterBody3D ", label, ": travels ", "no collision" if c == null else str(snapped(c.get_travel().length(), 0.01)))
	cb.queue_free()
	f.queue_free()
	await physics_frame

func _initialize() -> void:
	holder2 = Node2D.new()
	holder3 = Node3D.new()
	root.add_child(holder2)
	root.add_child(holder3)
	await process_frame
	await physics_frame

	print("2D, circle radius 10, floor top at y=100; the centre rests at 100 minus the effective radius")
	await drop2("scale 1 (expect 90)", Vector2.ONE, Vector2.ONE)
	await drop2("body scale 2 (80 if the shape grows)", Vector2(2, 2), Vector2.ONE)
	await drop2("body scale 0.5 (95 if the shape shrinks)", Vector2(0.5, 0.5), Vector2.ONE)
	await drop2("shape scale 2 (80)", Vector2.ONE, Vector2(2, 2))
	await drop2("body scale (2, 1) (90 for an ellipse 20 wide, 10 tall)", Vector2(2, 1), Vector2.ONE)
	await drop2("body scale (1, 2) (80 for an ellipse 10 wide, 20 tall)", Vector2(1, 2), Vector2.ONE)
	await drop2("body scale (-1, 1) (90)", Vector2(-1, 1), Vector2.ONE)

	print("2D, moving a CharacterBody2D with move_and_collide (the floor top is at y=100)")
	await slide2("scale 1 (expect 90)", Vector2.ONE, Vector2.ONE, Vector2.DOWN)
	await slide2("body scale 2 (80)", Vector2(2, 2), Vector2.ONE, Vector2.DOWN)
	await slide2("body scale (2, 1) (90)", Vector2(2, 1), Vector2.ONE, Vector2.DOWN)
	await slide2("body scale (1, 2) (80)", Vector2(1, 2), Vector2.ONE, Vector2.DOWN)
	await wall2("scale 1 (expect 90)", Vector2.ONE)
	await wall2("scale (-1, 1), as a flip (90)", Vector2(-1, 1))
	await wall2("scale (2, 1) (80)", Vector2(2, 1))

	print("3D, sphere radius 1, floor top at y=0; the centre rests at the effective radius")
	await drop3("scale 1 (expect 1)", Vector3.ONE, Vector3.ONE)
	await drop3("body scale 2 (2 if the shape grows)", Vector3(2, 2, 2), Vector3.ONE)
	await drop3("shape scale 2 (2)", Vector3.ONE, Vector3(2, 2, 2))
	await drop3("body scale (2, 1, 1) (1 for an ellipsoid)", Vector3(2, 1, 1), Vector3.ONE)
	await drop3("body scale (1, 2, 1) (2 for an ellipsoid)", Vector3(1, 2, 1), Vector3.ONE)
	await drop3("shape scale (1, 2, 1) (2)", Vector3.ONE, Vector3(1, 2, 1))
	await drop3("body scale (-1, 1, 1) (1)", Vector3(-1, 1, 1), Vector3.ONE)

	print("3D, moving a CharacterBody3D with move_and_collide from y=5 (expect 4 at scale 1)")
	await slide3("scale 1", Vector3.ONE, Vector3.ONE)
	await slide3("body scale 2 (3)", Vector3(2, 2, 2), Vector3.ONE)
	await slide3("body scale (2, 1, 1) (4)", Vector3(2, 1, 1), Vector3.ONE)
	await slide3("body scale (1, 2, 1) (3)", Vector3(1, 2, 1), Vector3.ONE)
	print("done")
	quit()
