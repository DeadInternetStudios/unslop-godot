#! godot 4.3
extends CharacterBody2D

var target: Node2D

func _ready():
	global_position = Vector2(10, 10)
	var d = target.global_position
	translate(Vector2.RIGHT)
	print(d, get_child_count())
	print(target, target.is_in_group("enemy"))
