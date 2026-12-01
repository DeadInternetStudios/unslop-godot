extends Node

func bake_data(text: String) -> void:
	if not Engine.is_editor_hint():
		return
	var file := FileAccess.open("res://baked.json", FileAccess.WRITE)
	file.store_string(text)
