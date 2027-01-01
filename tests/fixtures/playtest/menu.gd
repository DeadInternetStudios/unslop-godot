extends Control

func _ready() -> void:
	$Play.pressed.connect(_start)

func _start() -> void:
	get_tree().change_scene_to_file("res://round.tscn")
