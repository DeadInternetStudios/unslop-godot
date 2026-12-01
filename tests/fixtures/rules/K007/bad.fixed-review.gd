extends Node

const SAVE_PATH = "user://savegame.json"

func save_game(data: Dictionary) -> void:
	var file := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	file.store_string(JSON.stringify(data))

func load_game() -> Dictionary:
	var file := FileAccess.open(SAVE_PATH, FileAccess.READ)
	return JSON.parse_string(file.get_as_text())

func has_save() -> bool:
	return FileAccess.file_exists("user://savegame.json")

func save_settings() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("audio", "volume", 0.5)
	cfg.save("user://settings.cfg")

func save_level(level: Resource) -> void:
	ResourceSaver.save(level, "user://saved/level_1.tres")

func make_folders() -> void:
	DirAccess.make_dir_recursive_absolute("user://saves")

func save_slot(slot: int, text: String) -> void:
	var f := FileAccess.open("user://saves/slot_%d.sav" % slot, FileAccess.WRITE_READ)
	f.store_string(text)
