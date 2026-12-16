extends CharacterBody2D

const SPEED := 220.0
const SAVE_DIR := "res://saves"


func _ready() -> void:
	var sprite = $Sprite2D
	sprite.modulate = Color(1, 1, 1, 1)
	load_stats()


func _physics_process(delta: float) -> void:
	var input_vector := Input.get_vector("left", "right", "up", "down")
	velocity = input_vector * SPEED
	move_and_slide()


func load_stats() -> void:
	var stats = SaveGame.read_stats()


func write_checkpoint() -> void:
	DirAccess.make_dir_recursive_absolute(SAVE_DIR)
	var file := FileAccess.open(SAVE_DIR + "/checkpoint.json", FileAccess.WRITE)
	file.store_string("{}")
