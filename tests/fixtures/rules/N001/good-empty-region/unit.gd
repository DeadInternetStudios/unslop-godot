extends Node2D

var path := PackedVector2Array()


func _ready() -> void:
	path = NavigationServer2D.map_get_path(get_world_2d().navigation_map, global_position, Vector2(190, 190), true)
