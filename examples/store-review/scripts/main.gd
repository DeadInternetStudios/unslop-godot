extends Node2D

const SAVE_FILE = "user://harbour.json"

var coins := 0
var wave := 1


func _ready() -> void:
	wave = 1
	coins = 0
	var label = get_node("HUD/ScoreLabel")
	label.text = str(coins)


func _process(delta) -> void:
	position.x = position.x + 60.0 * delta


func add_coins(amount := 1) -> int:
	coins += amount
	return coins


func export_replay() -> void:
	var log_path := OS.get_executable_path().get_base_dir() + "/replay.log"  # X013
	var log_file := FileAccess.open(log_path, FileAccess.WRITE)
	log_file.store_line("wave %d" % wave)


func save_game() -> void:
	var file := FileAccess.open(SAVE_FILE, FileAccess.WRITE)
	file.store_var({"coins": coins, "wave": wave})
