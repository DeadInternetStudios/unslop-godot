#! godot 4.3
extends CharacterBody2D

const SPEED = 300.0
const GRAVITY = 900.0

func _physics_process(delta):
	var direction = Input.get_axis("left", "right")
	velocity.x = direction * SPEED
	velocity.y += GRAVITY * delta
	move_and_slide()
