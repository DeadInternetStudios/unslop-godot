#! godot 4.3
extends Node

func f(plane: Plane, other: Vector3) -> void:
	var hit = plane.intersects_ray(Vector3.ZERO, Vector3.ONE)
	var moved = hit - other
	var again = moved * 2.0
	print(again)
