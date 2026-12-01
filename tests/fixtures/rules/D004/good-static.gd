#! godot 4.3
extends Node2D

func _process(delta):
	position += Vector2(10, 0) * delta
	rotation += delta
