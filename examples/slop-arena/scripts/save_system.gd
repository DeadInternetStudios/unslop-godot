extends Node
## Keeps the high score and the last position of the player between runs.

const SAVE_PATH = "res://savegame.json"


func save_game(high_score: int, last_position: Vector2) -> void:
	var data := {
		"high_score": high_score,
		"last_position": last_position,
	}
	var file := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	file.store_string(JSON.stringify(data))


func load_game() -> Dictionary:
	if not FileAccess.file_exists(SAVE_PATH):
		return {}
	var file := FileAccess.open(SAVE_PATH, FileAccess.READ)
	return JSON.parse_string(file.get_as_text())
