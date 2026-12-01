extends CharacterBody2D

func _input(event: InputEvent) -> void: #~ I001
	if event.is_action_pressed("left"):
		print("left")
