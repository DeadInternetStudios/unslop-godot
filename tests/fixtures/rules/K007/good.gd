extends Node

const SAVE_PATH = "user://savegame.json"
const LEVELS = "res://data/levels.json"

func save_game(data: Dictionary) -> void:
	var file := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	file.store_string(JSON.stringify(data))

func load_levels() -> Variant:
	var file := FileAccess.open(LEVELS, FileAccess.READ)
	return JSON.parse_string(file.get_as_text())

func list_levels() -> PackedStringArray:
	return DirAccess.get_files_at("res://levels")

func level_exists(name: String) -> bool:
	return ResourceLoader.exists("res://levels/%s.tscn" % name)
