# When a navigation path can first be asked for (rule N001).
#
# Adds a navigation region (2D and 3D) and asks for a path in the same frame, then after every
# physics frame until a path comes back (at most 40 frames). Then asks each kind of query on a fresh
# map once per physics frame (what the closest-point queries give before the map is ready). Then does the same through a
# NavigationAgent: sets target_position right after the agent entered the tree, as `_ready()`
# would, and reads what the agent says. Where the server has map_get_iteration_id (4.3 and
# later), prints it too: the docs use "iteration id is 0" as the sign that the map has not
# synchronized yet.
#
#   node tools/run-probe.mjs tools/probes/navigation-sync.gd --godot 4.2
extends SceneTree

const MAX_FRAMES := 40

func region_2d() -> NavigationRegion2D:
	var poly := NavigationPolygon.new()
	poly.vertices = PackedVector2Array([Vector2(0, 0), Vector2(200, 0), Vector2(200, 200), Vector2(0, 200)])
	poly.add_polygon(PackedInt32Array([0, 1, 2, 3]))
	var r := NavigationRegion2D.new()
	r.navigation_polygon = poly
	return r

func region_3d() -> NavigationRegion3D:
	var mesh := NavigationMesh.new()
	mesh.vertices = PackedVector3Array([Vector3(0, 0, 0), Vector3(20, 0, 0), Vector3(20, 0, 20), Vector3(0, 0, 20)])
	mesh.add_polygon(PackedInt32Array([0, 1, 2, 3]))
	var r := NavigationRegion3D.new()
	r.navigation_mesh = mesh
	return r

func iteration_2d(map: RID) -> String:
	if ClassDB.class_has_method("NavigationServer2D", "map_get_iteration_id"):
		return str(NavigationServer2D.call("map_get_iteration_id", map))
	return "n/a"

func iteration_3d(map: RID) -> String:
	if ClassDB.class_has_method("NavigationServer3D", "map_get_iteration_id"):
		return str(NavigationServer3D.call("map_get_iteration_id", map))
	return "n/a"

func agent_report(a: Node, label: String) -> void:
	print("  ", label, ": finished=", a.is_navigation_finished(), " next=", a.get_next_path_position(), " path points=", a.get_current_navigation_path().size())

func _initialize() -> void:
	create_timer(60.0).timeout.connect(quit)
	var holder2 := Node2D.new()
	var holder3 := Node3D.new()
	root.add_child(holder2)
	root.add_child(holder3)
	await process_frame

	print("2D server query")
	var map2 := holder2.get_world_2d().navigation_map
	holder2.add_child(region_2d())
	print("  same frame as add_child: path points=", NavigationServer2D.map_get_path(map2, Vector2(10, 10), Vector2(190, 190), false).size(), ", iteration id ", iteration_2d(map2))
	var first2 := -1
	for i in MAX_FRAMES:
		await physics_frame
		if NavigationServer2D.map_get_path(map2, Vector2(10, 10), Vector2(190, 190), false).size() > 0:
			first2 = i + 1
			break
	print("  first path after physics frame ", first2, ", iteration id then ", iteration_2d(map2))

	print("3D server query")
	var map3 := holder3.get_world_3d().navigation_map
	holder3.add_child(region_3d())
	print("  same frame as add_child: path points=", NavigationServer3D.map_get_path(map3, Vector3(1, 0, 1), Vector3(19, 0, 19), false).size(), ", iteration id ", iteration_3d(map3))
	var first3 := -1
	for i in MAX_FRAMES:
		await physics_frame
		if NavigationServer3D.map_get_path(map3, Vector3(1, 0, 1), Vector3(19, 0, 19), false).size() > 0:
			first3 = i + 1
			break
	print("  first path after physics frame ", first3, ", iteration id then ", iteration_3d(map3))

	# What each query gives before the map has synchronized, in a world of its own: (500, 500) is outside
	# the 200 x 200 region, so a map that works answers (200, 200) for the closest point.
	print("2D queries on a fresh map, one line per physics frame")
	var vq2 := SubViewport.new()
	vq2.world_2d = World2D.new()
	root.add_child(vq2)
	vq2.add_child(region_2d())
	var mq2 := vq2.world_2d.navigation_map
	for i in 8:
		print("  frame ", i, ": closest_point=", NavigationServer2D.map_get_closest_point(mq2, Vector2(500, 500)), " owner valid=", NavigationServer2D.map_get_closest_point_owner(mq2, Vector2(500, 500)).is_valid(), " path points=", NavigationServer2D.map_get_path(mq2, Vector2(10, 10), Vector2(190, 190), false).size())
		await physics_frame
	print("3D queries on a fresh map, one line per physics frame")
	var vq3 := SubViewport.new()
	vq3.world_3d = World3D.new()
	root.add_child(vq3)
	vq3.add_child(region_3d())
	var mq3 := vq3.world_3d.navigation_map
	for i in 8:
		print("  frame ", i, ": closest_point=", NavigationServer3D.map_get_closest_point(mq3, Vector3(50, 0, 50)), " normal=", NavigationServer3D.map_get_closest_point_normal(mq3, Vector3(50, 0, 50)), " to_segment=", NavigationServer3D.map_get_closest_point_to_segment(mq3, Vector3(50, 5, 50), Vector3(50, -5, 50)), " owner valid=", NavigationServer3D.map_get_closest_point_owner(mq3, Vector3(50, 0, 50)).is_valid(), " path points=", NavigationServer3D.map_get_path(mq3, Vector3(1, 0, 1), Vector3(19, 0, 19), false).size())
		await physics_frame

	# The maps above are warm now; use fresh worlds for the agents: a SubViewport has its own map.
	print("2D agent, region and agent added together, target set at once")
	var vp2 := SubViewport.new()
	vp2.world_2d = World2D.new()
	root.add_child(vp2)
	var body2 := Node2D.new()
	body2.position = Vector2(10, 10)
	vp2.add_child(region_2d())
	vp2.add_child(body2)
	var agent2 := NavigationAgent2D.new()
	body2.add_child(agent2)
	agent2.target_position = Vector2(190, 190)
	agent_report(agent2, "right after target_position")
	var got2 := -1
	for i in MAX_FRAMES:
		await physics_frame
		agent2.get_next_path_position() # an agent updates its path when it is asked, as the usual loop does every frame
		if agent2.get_current_navigation_path().size() > 0:
			got2 = i + 1
			break
	agent_report(agent2, "after " + str(got2) + " physics frames (first with a path; -1 means none in " + str(MAX_FRAMES) + ")")

	print("3D agent")
	var vp3 := SubViewport.new()
	vp3.world_3d = World3D.new()
	root.add_child(vp3)
	var body3 := Node3D.new()
	body3.position = Vector3(1, 0, 1)
	vp3.add_child(region_3d())
	vp3.add_child(body3)
	var agent3 := NavigationAgent3D.new()
	body3.add_child(agent3)
	agent3.target_position = Vector3(19, 0, 19)
	agent_report(agent3, "right after target_position")
	var got3 := -1
	for i in MAX_FRAMES:
		await physics_frame
		agent3.get_next_path_position()
		if agent3.get_current_navigation_path().size() > 0:
			got3 = i + 1
			break
	agent_report(agent3, "after " + str(got3) + " physics frames (first with a path; -1 means none in " + str(MAX_FRAMES) + ")")
	print("done")
	quit()
