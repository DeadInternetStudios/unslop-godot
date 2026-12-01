extends Node2D


func _ready() -> void:
	var poly := NavigationPolygon.new()
	poly.vertices = PackedVector2Array([Vector2(0, 0), Vector2(200, 0), Vector2(200, 200), Vector2(0, 200)])
	poly.add_polygon(PackedInt32Array([0, 1, 2, 3]))
	var region := NavigationRegion2D.new()
	region.navigation_polygon = poly
	add_child(region)
	var path := NavigationServer2D.map_get_path(get_world_2d().navigation_map, Vector2(10, 10), Vector2(190, 190), false) #~ N001
	print(path)
