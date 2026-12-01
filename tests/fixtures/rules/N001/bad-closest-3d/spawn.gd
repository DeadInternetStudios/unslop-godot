extends Node3D


func _enter_tree() -> void:
	var map := get_world_3d().navigation_map
	global_position = NavigationServer3D.map_get_closest_point(map, global_position) #~ N001
