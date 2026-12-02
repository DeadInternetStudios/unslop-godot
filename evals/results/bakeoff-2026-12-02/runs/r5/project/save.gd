extends Node

const PATH := "user://runner.save"

var data := {"best": 0}


func load_data() -> void:
	if not FileAccess.file_exists(PATH):
		return
	var file := FileAccess.open(PATH, FileAccess.READ)
	data = file.get_var()


func save_data() -> void:
	var file := FileAccess.open(PATH, FileAccess.WRITE)
	file.store_var(data)
