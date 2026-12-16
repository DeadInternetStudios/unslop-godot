extends Node

const SETTINGS = "/home/player/.config/game/settings.json"  #~ X013

func save_settings(data: Dictionary) -> void:
	var file := FileAccess.open(SETTINGS, FileAccess.WRITE)
	if file == null:
		return
	file.store_string(JSON.stringify(data))
