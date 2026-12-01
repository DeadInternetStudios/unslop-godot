extends Control

func _ready() -> void:
	$Continue.disabled = not FileAccess.file_exists("res://savegame.json") #~ K007
