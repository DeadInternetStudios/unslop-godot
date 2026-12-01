# body_entered on a RigidBody (rule R006).
#
# Drops a RigidBody2D (and 3D) onto a floor and counts how often body_entered fires for each
# combination of contact_monitor and max_contacts_reported. Prints the defaults first.
#
#   node tools/run-probe.mjs tools/probes/contact-monitor.gd --godot 4.2
extends SceneTree

var holder2: Node2D
var holder3: Node3D
var hits := 0

func on_hit(_body: Node) -> void:
	hits += 1

func drop2(label: String, monitor: bool, reported: int) -> void:
	var f := StaticBody2D.new()
	f.position = Vector2(0, 110)
	var fs := CollisionShape2D.new()
	var fr := RectangleShape2D.new()
	fr.size = Vector2(1000, 20)
	fs.shape = fr
	f.add_child(fs)
	holder2.add_child(f)
	var ball := RigidBody2D.new()
	var cs := CollisionShape2D.new()
	var c := CircleShape2D.new()
	c.radius = 10.0
	cs.shape = c
	ball.add_child(cs)
	ball.contact_monitor = monitor
	ball.max_contacts_reported = reported
	hits = 0
	ball.body_entered.connect(on_hit)
	holder2.add_child(ball)
	for i in 120:
		await physics_frame
	print("  ", label, ": body_entered fired ", hits, " time(s)")
	ball.queue_free()
	f.queue_free()
	await physics_frame

func drop3(label: String, monitor: bool, reported: int) -> void:
	var f := StaticBody3D.new()
	f.position = Vector3(0, -0.5, 0)
	var fs := CollisionShape3D.new()
	var fb := BoxShape3D.new()
	fb.size = Vector3(50, 1, 50)
	fs.shape = fb
	f.add_child(fs)
	holder3.add_child(f)
	var ball := RigidBody3D.new()
	var cs := CollisionShape3D.new()
	var s := SphereShape3D.new()
	cs.shape = s
	ball.add_child(cs)
	ball.contact_monitor = monitor
	ball.max_contacts_reported = reported
	ball.position = Vector3(0, 3, 0)
	hits = 0
	ball.body_entered.connect(on_hit)
	holder3.add_child(ball)
	for i in 150:
		await physics_frame
	print("  ", label, ": body_entered fired ", hits, " time(s)")
	ball.queue_free()
	f.queue_free()
	await physics_frame

func _initialize() -> void:
	create_timer(60.0).timeout.connect(quit)
	holder2 = Node2D.new()
	holder3 = Node3D.new()
	root.add_child(holder2)
	root.add_child(holder3)
	await process_frame
	await physics_frame
	var d2 := RigidBody2D.new()
	var d3 := RigidBody3D.new()
	print("defaults: RigidBody2D contact_monitor=", d2.contact_monitor, " max_contacts_reported=", d2.max_contacts_reported, "; RigidBody3D contact_monitor=", d3.contact_monitor, " max_contacts_reported=", d3.max_contacts_reported)
	d2.free()
	d3.free()

	print("2D")
	await drop2("defaults (monitor off, 0 reported)", false, 0)
	await drop2("contact_monitor on, max_contacts_reported 0", true, 0)
	await drop2("contact_monitor off, max_contacts_reported 4", false, 4)
	await drop2("contact_monitor on, max_contacts_reported 4", true, 4)
	print("3D")
	await drop3("defaults (monitor off, 0 reported)", false, 0)
	await drop3("contact_monitor on, max_contacts_reported 0", true, 0)
	await drop3("contact_monitor off, max_contacts_reported 4", false, 4)
	await drop3("contact_monitor on, max_contacts_reported 4", true, 4)
	print("done")
	quit()
