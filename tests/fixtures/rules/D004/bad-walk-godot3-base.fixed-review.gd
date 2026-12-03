#! godot 4.3
extends CharacterBody2D

var speed = 200

func _physics_process(delta):
	position.x += 2  #~ D004
	velocity = Vector2(speed, 0)
	move_and_slide()
