#! godot 4.3
extends CharacterBody2D

# All of this is correct. Acceleration is scaled by delta, and move_and_collide takes a motion vector.
const ACCEL = 900.0
const MAX_SPEED = 200.0
var gravity: float = ProjectSettings.get_setting("physics/2d/default_gravity")

func _physics_process(delta):
	velocity.y += gravity * delta
	var target = Input.get_axis("left", "right") * MAX_SPEED
	velocity.x = move_toward(velocity.x, target, ACCEL * delta)
	var collision = move_and_collide(velocity * delta)
	if collision:
		velocity = velocity.slide(collision.get_normal())
