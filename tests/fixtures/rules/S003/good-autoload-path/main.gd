extends Node

func _ready():
	var g = get_node("/root/Globals")
	var s = get_node("/root/Globals/Sub")
	print(g, s)
