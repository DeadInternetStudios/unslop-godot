#! godot 4.3
extends CharacterBody2D

var gravity: float = ProjectSettings.get_setting("physics/2d/default_gravity")

func _physics_process(delta):
	velocity.y += gravity * delta
	velocity.y += 980.0 * delta
	velocity.x = move_toward(velocity.x, 0.0, 12.0)
	move_and_slide()
