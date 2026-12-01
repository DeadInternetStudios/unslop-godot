@tool
extends EditorScript

func _run() -> void:
	ResourceSaver.save(Resource.new(), "res://generated.tres")
	var file := FileAccess.open("res://generated.json", FileAccess.WRITE)
	file.store_string("{}")
