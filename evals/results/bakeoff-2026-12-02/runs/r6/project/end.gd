extends Control


func _ready() -> void:
	$Button.pressed.connect(_on_pressed)


func _on_pressed() -> void:
	Score.reset()
	get_tree().change_scene_to_file("res://main.tscn")
