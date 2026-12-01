extends Node

const SAVE_PATH = "res://savegame.json" #~ K007

func save_game(data: Dictionary) -> void:
	var file := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	file.store_string(JSON.stringify(data))

func load_game() -> Dictionary:
	var file := FileAccess.open(SAVE_PATH, FileAccess.READ)
	return JSON.parse_string(file.get_as_text())

func has_save() -> bool:
	return FileAccess.file_exists("res://savegame.json") #~ K007

func save_settings() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("audio", "volume", 0.5)
	cfg.save("res://settings.cfg") #~ K007

func save_level(level: Resource) -> void:
	ResourceSaver.save(level, "res://saved/level_1.tres") #~ K007

func make_folders() -> void:
	DirAccess.make_dir_recursive_absolute("res://saves") #~ K007

func save_slot(slot: int, text: String) -> void:
	var f := FileAccess.open("res://saves/slot_%d.sav" % slot, FileAccess.WRITE_READ) #~ K007
	f.store_string(text)
