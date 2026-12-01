# What scale does to collision shapes and physics bodies (rule Y002).
#
# Puts a static body with one shape at the origin and shoots rays along both axes to find where
# the shape's edges really are, for each way of scaling: the shape node, the body, uniform and
# not. The unscaled circle (radius 10, or 1 in 3D) is the control. Also reports what a frozen
# RigidBody and a CharacterBody do with a scale of 2.
#
#   node tools/run-probe.mjs tools/probes/scaled-shapes.gd --godot 4.2
extends SceneTree

var holder2: Node2D
var holder3: Node3D

func ray2(from: Vector2, to: Vector2) -> String:
	var q := PhysicsRayQueryParameters2D.create(from, to)
	var r := holder2.get_world_2d().direct_space_state.intersect_ray(q)
	return "none" if r.is_empty() else str(snapped(r["position"], Vector2(0.1, 0.1)))

func ray3(from: Vector3, to: Vector3) -> String:
	var q := PhysicsRayQueryParameters3D.create(from, to)
	var r := holder3.get_world_3d().direct_space_state.intersect_ray(q)
	return "none" if r.is_empty() else str(snapped(r["position"], Vector3(0.1, 0.1, 0.1)))

func measure2(label: String, body: PhysicsBody2D, shape: Shape2D, body_scale: Vector2, shape_scale: Vector2) -> void:
	body.scale = body_scale
	var cs := CollisionShape2D.new()
	cs.shape = shape
	cs.scale = shape_scale
	body.add_child(cs)
	holder2.add_child(body)
	await physics_frame
	await physics_frame
	print("  ", label, ": hit from the left at ", ray2(Vector2(-300, 0), Vector2(300, 0)), ", from above at ", ray2(Vector2(0, -300), Vector2(0, 300)), ", body.scale is now ", body.scale, ", shape node scale ", cs.scale)
	body.queue_free()
	await physics_frame

func measure3(label: String, body: PhysicsBody3D, shape: Shape3D, body_scale: Vector3, shape_scale: Vector3) -> void:
	body.scale = body_scale
	var cs := CollisionShape3D.new()
	cs.shape = shape
	cs.scale = shape_scale
	body.add_child(cs)
	holder3.add_child(body)
	await physics_frame
	await physics_frame
	print("  ", label, ": hit from the left at ", ray3(Vector3(-30, 0, 0), Vector3(30, 0, 0)), ", from above at ", ray3(Vector3(0, 30, 0), Vector3(0, -30, 0)), ", body.scale is now ", body.scale)
	body.queue_free()
	await physics_frame

func _initialize() -> void:
	holder2 = Node2D.new()
	holder3 = Node3D.new()
	root.add_child(holder2)
	root.add_child(holder3)
	await process_frame
	await physics_frame

	print("2D, circle radius 10 (left edge at -10, top at -10 when unscaled)")
	await measure2("unscaled", StaticBody2D.new(), CircleShape2D.new(), Vector2.ONE, Vector2.ONE)
	var circle := CircleShape2D.new()
	circle.radius = 10.0
	await measure2("unscaled, radius 10", StaticBody2D.new(), circle, Vector2.ONE, Vector2.ONE)
	await measure2("shape node scale 2", StaticBody2D.new(), circle, Vector2.ONE, Vector2(2, 2))
	await measure2("shape node scale (2, 1)", StaticBody2D.new(), circle, Vector2.ONE, Vector2(2, 1))
	await measure2("body scale 2", StaticBody2D.new(), circle, Vector2(2, 2), Vector2.ONE)
	await measure2("body scale (2, 1)", StaticBody2D.new(), circle, Vector2(2, 1), Vector2.ONE)

	print("2D, rectangle 20 x 20 (edges at -10 when unscaled)")
	var rect := RectangleShape2D.new()
	rect.size = Vector2(20, 20)
	await measure2("unscaled", StaticBody2D.new(), rect, Vector2.ONE, Vector2.ONE)
	await measure2("shape node scale (2, 1)", StaticBody2D.new(), rect, Vector2.ONE, Vector2(2, 1))
	await measure2("body scale (2, 1)", StaticBody2D.new(), rect, Vector2(2, 1), Vector2.ONE)

	print("2D, capsule radius 10, height 40")
	var capsule := CapsuleShape2D.new()
	capsule.radius = 10.0
	capsule.height = 40.0
	await measure2("unscaled", StaticBody2D.new(), capsule, Vector2.ONE, Vector2.ONE)
	await measure2("shape node scale (2, 1)", StaticBody2D.new(), capsule, Vector2.ONE, Vector2(2, 1))
	await measure2("shape node scale 2", StaticBody2D.new(), capsule, Vector2.ONE, Vector2(2, 2))

	print("2D, other bodies with scale 2 on the body (circle radius 10)")
	var rb := RigidBody2D.new()
	rb.freeze = true
	await measure2("RigidBody2D frozen", rb, circle, Vector2(2, 2), Vector2.ONE)
	var cb := CharacterBody2D.new()
	await measure2("CharacterBody2D", cb, circle, Vector2(2, 2), Vector2.ONE)

	print("3D, sphere radius 1 (left edge at -1 when unscaled)")
	var sphere := SphereShape3D.new()
	sphere.radius = 1.0
	await measure3("unscaled", StaticBody3D.new(), sphere, Vector3.ONE, Vector3.ONE)
	await measure3("shape node scale 2", StaticBody3D.new(), sphere, Vector3.ONE, Vector3(2, 2, 2))
	await measure3("shape node scale (2, 1, 1)", StaticBody3D.new(), sphere, Vector3.ONE, Vector3(2, 1, 1))
	await measure3("body scale 2", StaticBody3D.new(), sphere, Vector3(2, 2, 2), Vector3.ONE)
	await measure3("body scale (2, 1, 1)", StaticBody3D.new(), sphere, Vector3(2, 1, 1), Vector3.ONE)

	print("3D, box 2 x 2 x 2")
	var box := BoxShape3D.new()
	box.size = Vector3(2, 2, 2)
	await measure3("unscaled", StaticBody3D.new(), box, Vector3.ONE, Vector3.ONE)
	await measure3("shape node scale (2, 1, 1)", StaticBody3D.new(), box, Vector3.ONE, Vector3(2, 1, 1))
	await measure3("body scale (2, 1, 1)", StaticBody3D.new(), box, Vector3(2, 1, 1), Vector3.ONE)

	print("3D, other bodies with scale 2 on the body (sphere radius 1)")
	var rb3 := RigidBody3D.new()
	rb3.freeze = true
	await measure3("RigidBody3D frozen", rb3, sphere, Vector3(2, 2, 2), Vector3.ONE)
	await measure3("CharacterBody3D", CharacterBody3D.new(), sphere, Vector3(2, 2, 2), Vector3.ONE)
	print("done")
	quit()
