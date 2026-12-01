extends Node2D


func _ready() -> void:
	var map: RID = NavigationServer3D.get_maps()[0]
	var path := NavigationServer3D.map_get_path(map, Vector3.ZERO, Vector3(5, 0, 5), true)
	print(path.size())
