extends Node3D

var t := 0.0

func _process(delta: float) -> void:
	t += delta
	position.y = sin(t * 2.0) * 0.5
