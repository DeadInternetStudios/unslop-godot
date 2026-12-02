#! godot 4.3
extends CharacterBody2D

const SPEED = 300.0

func _physics_process(delta):
	var direction = Input.get_axis("left", "right")
	velocity = Vector2(direction * SPEED * delta, velocity.y)  #~ D002
	move_and_slide()
