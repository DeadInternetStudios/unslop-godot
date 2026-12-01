#! godot 4.3
extends CharacterBody2D

const SPEED = 300.0

func _physics_process(delta):
	velocity = move_and_slide(velocity, Vector2.UP)  #~ V005
	velocity = move_and_slide(velocity)  #~ V005
	move_and_slide(Vector2(1, 0) * SPEED)  #~ V005
	velocity = move_and_slide(Vector2.ZERO, Vector2.LEFT)  #~ V005
	var moved = move_and_slide(velocity, Vector2.UP, true)  #~ V005
	move_and_slide_with_snap(velocity, Vector2.DOWN * 8, Vector2.UP)  #~ V005
