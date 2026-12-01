#! godot 4.3
extends RigidBody2D

var target := Vector2.ZERO

func _physics_process(delta):
	position += (target - position) * delta  #~ D004
	global_position = global_position + Vector2(1, 0) * delta  #~ D004

func _process(delta):
	rotation += delta  #~ D004
