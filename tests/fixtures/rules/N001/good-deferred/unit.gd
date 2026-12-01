extends Node2D

var path := PackedVector2Array()


func _ready() -> void:
	call_deferred("_plan")


func _plan() -> void:
	var map := get_world_2d().navigation_map
	path = NavigationServer2D.map_get_path(map, global_position, Vector2(190, 190), true)
