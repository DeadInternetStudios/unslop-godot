extends CharacterBody2D


func _physics_process(_delta: float) -> void:
	look_at(get_viewport().get_mouse_position())
	move_and_slide()
