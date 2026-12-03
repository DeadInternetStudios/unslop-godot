#! godot 4.4
extends CharacterBody2D

func _physics_process(delta):
	if Input.is_action_pressed("ui_right"):
		global_position.x += 2  #~ D004
	move_and_slide()
