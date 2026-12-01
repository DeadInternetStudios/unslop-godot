#! godot 4.3
extends Node

func f(plane: Plane, other: Vector3) -> void:
	var hit := plane.intersects_ray(Vector3.ZERO, Vector3.ONE)  #~ T001
	var moved := hit - other  #~ T001
	var again := moved * 2.0  #~ T001
	print(again)
