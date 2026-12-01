#! godot 4.3
extends CharacterBody2D

const GRAVITY = 9.8

func _physics_process(delta):
	velocity.y += 9.8 * delta  #~ D006
	velocity.y += GRAVITY * delta  #~ D006
	velocity.y += 10  #~ D006
	move_and_slide()
