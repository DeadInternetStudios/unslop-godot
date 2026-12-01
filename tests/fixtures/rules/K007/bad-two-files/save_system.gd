extends Node

func save_game(text: String) -> void:
	var file := FileAccess.open("res://savegame.json", FileAccess.WRITE) #~ K007
	file.store_string(text)
