extends Node2D

var path := PackedVector2Array()


func _ready() -> void:
	var timer := get_tree().create_timer(1.0)
	timer.timeout.connect(func() -> void:
		path = NavigationServer2D.map_get_path(get_world_2d().navigation_map, global_position, Vector2(190, 190), true))
