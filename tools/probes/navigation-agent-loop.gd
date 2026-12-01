# Does an agent whose target was set in _ready() recover on its own (rule N001)?
#
# A body with a NavigationAgent2D sets target_position in _ready(), the way many scripts do, and
# follows the agent in _physics_process with the usual loop (return when finished, else move
# toward get_next_path_position()). Counts the physics frame in which it first moves, where it ends
# up, and how many times navigation_finished fired. A second body sets the target after one
# physics frame, the way the docs show, for comparison. A third does a one-shot server query in
# _ready() and keeps the answer.
#
#   node tools/run-probe.mjs tools/probes/navigation-agent-loop.gd --godot 4.2
extends SceneTree

class Mover extends Node2D:
	var agent: NavigationAgent2D
	var wait_a_frame := false
	var frame := 0
	var started_at := -1
	var finished_count := 0

	func _ready() -> void:
		agent = NavigationAgent2D.new()
		add_child(agent)
		agent.navigation_finished.connect(func(): finished_count += 1)
		if wait_a_frame:
			await get_tree().physics_frame
		agent.target_position = Vector2(190, 190)

	func _physics_process(delta: float) -> void:
		frame += 1
		if agent.is_navigation_finished():
			return
		var next := agent.get_next_path_position()
		var d := next - global_position
		if d.length() > 0.5 and started_at < 0:
			started_at = frame
		global_position += d.normalized() * minf(d.length(), 100.0 * delta)

class OneShot extends Node2D:
	var answer := -1
	func _ready() -> void:
		answer = NavigationServer2D.map_get_path(get_world_2d().navigation_map, Vector2(10, 10), Vector2(190, 190), false).size()

func region_2d() -> NavigationRegion2D:
	var poly := NavigationPolygon.new()
	poly.vertices = PackedVector2Array([Vector2(0, 0), Vector2(200, 0), Vector2(200, 200), Vector2(0, 200)])
	poly.add_polygon(PackedInt32Array([0, 1, 2, 3]))
	var r := NavigationRegion2D.new()
	r.navigation_polygon = poly
	return r

func trial(label: String, wait_a_frame: bool) -> void:
	var vp := SubViewport.new()
	vp.world_2d = World2D.new()
	root.add_child(vp)
	vp.add_child(region_2d())
	var m := Mover.new()
	m.wait_a_frame = wait_a_frame
	m.position = Vector2(10, 10)
	vp.add_child(m)
	for i in 240:
		await physics_frame
	print("  ", label, ": first moved in physics frame ", m.started_at, ", ended at ", snapped(m.global_position, Vector2(0.1, 0.1)), ", navigation_finished fired ", m.finished_count, " time(s)")
	vp.queue_free()
	await physics_frame

func _initialize() -> void:
	create_timer(90.0).timeout.connect(quit)
	await process_frame
	await trial("target_position in _ready()", false)
	await trial("target_position after await physics_frame", true)
	var vp := SubViewport.new()
	vp.world_2d = World2D.new()
	root.add_child(vp)
	vp.add_child(region_2d())
	var o := OneShot.new()
	vp.add_child(o)
	for i in 30:
		await physics_frame
	print("  one-shot server query in _ready(): got ", o.answer, " path points (a query 30 frames later would give 2)")
	print("done")
	quit()
