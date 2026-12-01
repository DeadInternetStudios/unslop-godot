extends Node2D

@export var goal := Vector2(190, 190)


func _ready() -> void:
	var map := get_world_2d().navigation_map
	var route := NavigationServer2D.map_get_path(map, global_position, goal, false) #~ N001
	print(route.size())
