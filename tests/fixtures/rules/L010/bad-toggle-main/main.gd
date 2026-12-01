extends Node2D

func _input(event: InputEvent) -> void:
	if event.is_action_pressed("jump"):
		get_tree().paused = !get_tree().paused #~ L010
