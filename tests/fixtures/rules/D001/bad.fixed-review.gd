#! godot 4.3
extends Node2D

const SPIN := 0.05

func _process(delta):
	position.x += 120 * delta
	rotation += 6 * delta
	rotate(3 * delta)
	modulate.a -= 0.6 * delta
	position += Vector2(60, 0) * delta
	rotation = rotation + SPIN  #~ D001

func _physics_process(_delta):
	global_position.y -= 180 * _delta
