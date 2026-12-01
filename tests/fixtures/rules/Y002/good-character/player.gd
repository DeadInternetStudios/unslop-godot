extends CharacterBody2D


func _physics_process(_delta: float) -> void:
	if velocity.x != 0.0:
		scale.x = -1 if velocity.x < 0.0 else 1
	move_and_slide()
