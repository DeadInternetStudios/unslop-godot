#! godot 4.3
extends CharacterBody2D

const SPEED = 300.0

func _physics_process(delta):
	velocity = Input.get_vector("left", "right", "up", "down") * SPEED
	velocity *= delta; print(velocity)  #~ D002
	move_and_slide()
