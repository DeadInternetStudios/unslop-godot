extends Node

func bake(text: String) -> void:
	var file := FileAccess.open("res://baked.json", FileAccess.WRITE)
	file.store_string(text)
