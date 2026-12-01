extends CharacterBody2D

const SPEED := 200.0

func _physics_process(_delta: float) -> void:
	velocity.x = Input.get_axis("move_left", "move_right") * SPEED
	move_and_slide()
