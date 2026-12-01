#! godot 4.3
extends CharacterBody2D

func _physics_process(delta):
	velocity = Input.get_vector("left", "right", "up", "down") * 300.0
	move_and_slide()
