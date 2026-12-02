#! godot 4.3
extends CharacterBody2D

# Delta inside a damping factor, an acceleration or a step size is correct: only a velocity that is set to a step is wrong.
const SPEED = 300.0
const FRICTION = 8.0
const GRAVITY = 900.0

func _physics_process(delta):
	var direction = Input.get_axis("left", "right")
	velocity = Vector2(direction * SPEED, velocity.y + GRAVITY * delta)
	velocity *= 1.0 - FRICTION * delta
	velocity.x *= pow(0.5, delta * 60.0)
	velocity = Vector2(move_toward(velocity.x, 0.0, FRICTION * delta), velocity.y)
	velocity = velocity.move_toward(Vector2.ZERO, FRICTION * delta)
	move_and_slide()
