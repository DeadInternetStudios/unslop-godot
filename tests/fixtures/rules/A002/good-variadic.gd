#! godot 4.5
extends Node

func collect(first: int, ...rest: Array) -> int:
	return first + rest.size()

func _ready() -> void:
	var a := collect(1)
	var b := collect(1, 2, 3, 4)
	print(a, b)
