extends Node

const SAVE_DIR := "user://saves"

func save_slot(slot: int, data: Dictionary) -> void:
	DirAccess.make_dir_recursive_absolute(SAVE_DIR)
	var path := SAVE_DIR + "/slot_%d.json" % slot
	var file := FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		return
	file.store_string(JSON.stringify(data))

func save_settings() -> void:
	var settings := ConfigFile.new()
	settings.set_value("video", "fullscreen", false)
	settings.save("user://settings.cfg")

func read_replay() -> String:
	var path := ProjectSettings.globalize_path("user://replay.log")
	return path
