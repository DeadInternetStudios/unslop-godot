#! godot 4.3
extends Node2D

const SPIN := 0.05

func _process(delta):
	position.x += 2  #~ D001
	rotation += 0.1  #~ D001
	rotate(0.05)  #~ D001
	modulate.a -= 0.01  #~ D001
	position += Vector2(1, 0)  #~ D001
	rotation = rotation + SPIN  #~ D001

func _physics_process(_delta):
	global_position.y -= 3  #~ D001
