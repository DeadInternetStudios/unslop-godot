#! godot 4.3
extends CharacterBody2D

const SPEED = 300.0

func _physics_process(delta):
	var direction = Input.get_axis("left", "right")
	velocity.x = direction * SPEED * delta  #~ D002
	velocity.y = Input.get_axis("up", "down") * SPEED * delta  #~ D002
	move_and_slide()
