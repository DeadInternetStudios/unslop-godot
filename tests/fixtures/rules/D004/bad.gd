#! godot 4.3
extends CharacterBody2D

const SPEED = 300.0

func _process(delta):
	var direction := Input.get_vector("left", "right", "up", "down")
	velocity = direction * SPEED
	move_and_slide()  #~ D004

func _physics_process(delta):
	position += velocity * delta  #~ D004
	position.x += 2.0 * delta  #~ D004
	global_position = global_position + velocity * delta  #~ D004
