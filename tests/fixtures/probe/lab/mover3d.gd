extends CharacterBody3D

func _physics_process(_delta: float) -> void:
	velocity.x = 5.0
	move_and_slide()
